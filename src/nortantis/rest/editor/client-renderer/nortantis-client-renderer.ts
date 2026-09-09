namespace NortantisClient {
	const workerUrl = typeof document === 'undefined' ? '' : (document.currentScript as HTMLScriptElement | null)?.src || '/editor/nortantis-client-renderer.js';
	export class NortantisClientRenderer {
		private readonly compositor: PixiCompositor;
		private readonly document = new RendererDocument();
		private readonly journal = new OperationJournal();
		private readonly mapCreator: ClientMapCreator;
		private readonly brushGhost: BrushGhostController;
		private readonly logger: ((flag: string, event: string, payload?: Record<string, unknown>) => void) | null;
		private sessionId: string | null = null;
		private projectName = '';
		private modelReady = false;
		private renderQueue: Promise<void> = Promise.resolve();
		private worker: RenderWorkerClient | null = null;
		private generation = 0;
		private refreshController: AbortController | null = null;
		private pendingCenters = new Set<number>();
		private renderScheduled = false;
		private transientOperations: RendererOperation[] = [];
		private baselineModel: RenderModel | null = null;
		private frameReady: Promise<void> = Promise.resolve();
		private deferredRenderTimer: number | null = null;
		private deferredRenderWaiters: { resolve: () => void; reject: (error: Error) => void }[] = [];

		constructor(private readonly options: RendererFactoryOptions) {
			this.logger = options.log || null;
			this.compositor = new PixiCompositor(options.mapSurface, this.logger);
			this.mapCreator = new ClientMapCreator(this.logger);
			this.brushGhost = new BrushGhostController(this.compositor, this.logger);
			void this.brushGhost.initialize();
		}

		setSession(session: { sessionId: string | null; projectName: string }): void {
			if (this.sessionId !== session.sessionId) {
				this.clear();
				this.document.settings = null;
				this.document.centers.clear();
				this.document.edges.clear();
				this.journal.clear();
			}
			this.sessionId = session.sessionId;
			this.projectName = session.projectName || '';
		}

		setMetadata(metadata: Record<string, any> | null): void {
			this.document.metadata = metadata;
			this.brushGhost.setMetadata(metadata);
		}

		setTopology(_topology: unknown): void {
			// RendererDocument owns the authoritative topology; this hook remains for editor compatibility.
		}

		async loadRenderModel(model: RenderModel): Promise<void> {
			const started = performance.now();
			const generation = this.generation;
			this.document.load(model);
			this.baselineModel = structuredClone(model);
			this.transientOperations = [];
			if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function') {
				this.worker?.dispose();
				this.worker = new RenderWorkerClient(workerUrl, (bitmap, durationMs) => {
					if (generation !== this.generation) return;
					this.present(bitmap);
					this.logger?.('CLIENT_MAP_CREATOR_LOGGING', 'worker:frame', { durationMs: Math.round(durationMs) });
				}, error => {
					if (generation !== this.generation) return;
					this.modelReady = false;
					this.worker = null;
					this.logger?.('CLIENT_RENDERER_LOGGING', 'worker:error', { error: String(error) });
				});
				await this.worker.load(model, this.options.mapCanvas);
				if (generation === this.generation) this.modelReady = true;
				return;
			}
			await this.mapCreator.loadImages(model.images);
			await this.mapCreator.setFallbackMap(this.options.mapCanvas);
			if (generation !== this.generation) return;
			this.modelReady = true;
			await this.renderNow();
			this.logger?.('CLIENT_RENDERER_LOGGING', 'model:loaded', {
				sessionId: this.sessionId,
				projectName: this.projectName,
				revision: this.document.revision,
				centerCount: this.document.centers.size,
				edgeCount: this.document.edges.size,
				durationMs: Math.round(performance.now() - started)
			});
		}

		isRenderModelReady(): boolean {
			return this.modelReady;
		}

		async syncBaseMapFromCanvas(canvas: HTMLCanvasElement): Promise<void> {
			await this.mapCreator.setFallbackMap(canvas);
			await this.compositor.setCanvas(canvas);
			this.brushGhost.setMapSize(canvas.width);
		}

		prepareOperation(operation: RendererOperation): RendererOperation {
			return this.modelReady ? this.document.prepareOperation(operation) : structuredClone(operation);
		}

		getEditorTopology(): BrushPolygon[] {
			return this.modelReady ? this.document.editorTopologyPolygons() : [];
		}

		regionAtProjectPoint(x: number, y: number): { regionId: number; color: string } | null {
			return this.modelReady ? this.document.regionAtProjectPoint(x, y) : null;
		}

		textAtProjectPoint(x: number, y: number): TextModel | null {
			return this.modelReady ? this.document.textAtProjectPoint(x, y) : null;
		}

		exportRenderModel(): RenderModel | null {
			return this.modelReady ? this.document.toRenderModel() : null;
		}

		async whenIdle(): Promise<void> {
			await this.frameReady.catch(() => {});
			await this.renderQueue.catch(() => {});
		}

		async exportImageBase64(format: 'png' | 'jpg' | 'jpeg' = 'png', quality = 0.92): Promise<string> {
			await this.whenIdle();
			const canvas = this.options.mapCanvas;
			if (!canvas.width || !canvas.height) return '';
			const mime = format === 'png' ? 'image/png' : 'image/jpeg';
			const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, mime, quality));
			if (!blob) return '';
			const bytes = new Uint8Array(await blob.arrayBuffer());
			let binary = '';
			const chunk = 0x8000;
			for (let offset = 0; offset < bytes.length; offset += chunk) binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
			return btoa(binary);
		}

		recordOperation(operation: RendererOperation): Promise<void> {
			if (operation.type === 'terrain.stroke') {
				this.transientOperations = this.transientOperations.filter((entry) => entry.type !== 'terrain.brush');
			}
			this.journal.record(operation);
			this.frameReady = this.applyPreviewOperation(operation);
			return this.frameReady;
		}

		previewOperation(operation: RendererOperation): Promise<void> {
			if (operation.type === 'terrain.brush') {
				this.transientOperations.push(structuredClone(operation));
				if (this.transientOperations.length > 512) this.transientOperations.splice(0, this.transientOperations.length - 512);
			}
			this.frameReady = this.applyPreviewOperation(operation);
			return this.frameReady;
		}

		replayOperations(operations: RendererOperation[]): Promise<void> {
			if (!this.modelReady || !this.baselineModel) return Promise.resolve();
			const baseline = structuredClone(this.baselineModel);
			this.document.load(baseline);
			this.journal.clear();
			for (const operation of operations) {
				this.journal.record(operation);
				this.document.applyLocalOperation(operation);
			}
			this.transientOperations = [];
			if (this.worker) { this.frameReady = this.worker.post({ type: 'replay', model: baseline, operations }); return this.frameReady; }
			this.pendingCenters = new Set(this.document.centers.keys());
			this.enqueueRender(this.pendingCenters, 'history:replay');
			this.frameReady = this.renderQueue;
			return this.frameReady;
		}

		rebase(): void {
			if (!this.modelReady) return;
			this.baselineModel = structuredClone(this.document.toRenderModel());
			this.journal.clear();
			this.transientOperations = [];
		}

		acknowledgeOperations(revision: number, operations: RendererOperation[], delta?: RenderDelta | null): void {
			this.journal.acknowledge(revision, operations);
			if (delta && this.modelReady) {
				this.journal.pruneThroughRevision(revision);
				const optimisticOperations = [...this.journal.pendingOperations(), ...this.transientOperations.map((entry) => structuredClone(entry))];
				const changed = this.document.reconcileDelta(delta, optimisticOperations);
				this.document.revision = revision;
				if (this.worker) {
					void this.worker.post({ type: 'reconcile', delta, operations: optimisticOperations });
					return;
				}
				this.enqueueRender(changed, 'operation:authoritative-delta');
			}
		}

		discardPendingOperations(operations: RendererOperation[]): void {
			this.journal.discard(operations);
		}

		renderBrushGhost(payload: BrushGhostPayload): void {
			this.brushGhost.render(payload);
		}

		clearBrushGhost(): void {
			this.brushGhost.clear();
		}

		async refreshFromServer(): Promise<boolean> {
			// Kept as a compatibility method for older editor.js builds. No network/runtime server is involved.
			return this.modelReady;
		}

		clear(): void {
			this.generation++;
			this.refreshController?.abort();
			this.worker?.dispose();
			this.worker = null;
			this.pendingCenters.clear();
			this.transientOperations = [];
			this.baselineModel = null;
			this.modelReady = false;
			if (this.deferredRenderTimer != null) clearTimeout(this.deferredRenderTimer);
			this.deferredRenderTimer = null;
			for (const waiter of this.deferredRenderWaiters) waiter.resolve();
			this.deferredRenderWaiters = [];
			this.frameReady = Promise.resolve();
			this.journal.clear();
			this.brushGhost.clear();
			this.compositor.clear();
		}

		private applyPreviewOperation(operation: RendererOperation): Promise<void> {
			if (!this.modelReady) return Promise.resolve();
			const changed = this.document.applyLocalOperation(operation);
			if (this.worker) {
				if (this.deferFullFrameFor(String(operation.type || ''))) {
					this.worker.postState({ type: 'operation', operation, render: false });
					return this.scheduleDeferredFullFrame();
				}
				return this.worker.post({ type: 'operation', operation });
			}
			this.enqueueRender(changed, 'operation:local');
			return this.renderQueue;
		}

		private deferFullFrameFor(type: string): boolean {
			return type === 'terrain.stroke' || type === 'terrain.brush' || type === 'region.paint' || type === 'region.islands.lasso'
				|| type === 'region.boundary.draw' || type === 'region.boundary.erase';
		}

		private scheduleDeferredFullFrame(): Promise<void> {
			const promise = new Promise<void>((resolve, reject) => this.deferredRenderWaiters.push({ resolve, reject }));
			if (this.deferredRenderTimer != null) clearTimeout(this.deferredRenderTimer);
			this.deferredRenderTimer = setTimeout(() => {
				this.deferredRenderTimer = null;
				const waiters = this.deferredRenderWaiters;
				this.deferredRenderWaiters = [];
				const worker = this.worker;
				if (!worker) { for (const waiter of waiters) waiter.resolve(); return; }
				const started = performance.now();
				void worker.post({ type: 'render' }).then(() => {
					this.logger?.('CLIENT_MAP_CREATOR_LOGGING', 'deferred:frame', { durationMs: Math.round((performance.now() - started) * 10) / 10, coalescedOperationCount: waiters.length });
					for (const waiter of waiters) waiter.resolve();
				}).catch(error => { for (const waiter of waiters) waiter.reject(error); });
			}, 900) as unknown as number;
			return promise;
		}

		private enqueueRender(changed: Set<number>, reason: string): void {
			for (const id of changed) this.pendingCenters.add(id);
			if (this.renderScheduled) return;
			this.renderScheduled = true;
			const generation = this.generation;
			this.renderQueue = this.renderQueue
				.catch(() => {})
				.then(async () => {
					await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
					this.renderScheduled = false;
					if (generation !== this.generation) return;
					const centers = this.pendingCenters;
					this.pendingCenters = new Set();
					const started = performance.now();
					await this.renderNow(centers);
					this.logger?.('CLIENT_RENDERER_LOGGING', reason, {
						changedCenterCount: changed.size,
						durationMs: Math.round(performance.now() - started)
					});
				}).catch(error => {
					this.modelReady = false;
					this.logger?.('CLIENT_RENDERER_LOGGING', 'render:error', { error: String(error) });
				});
		}

		private async renderNow(changed?: Set<number>): Promise<void> {
			if (!this.modelReady) return;
			const generation = this.generation;
			const rendered = await this.mapCreator.render(this.document, changed);
			if (generation !== this.generation) return;
			this.present(rendered.canvas);
		}

		private present(rendered: RasterCanvas | ImageBitmap): void {
			const mapCanvas = this.options.mapCanvas;
			if (mapCanvas.width !== rendered.width || mapCanvas.height !== rendered.height) {
				mapCanvas.width = rendered.width;
				mapCanvas.height = rendered.height;
			}
			const context = mapCanvas.getContext('2d');
			context?.clearRect(0, 0, mapCanvas.width, mapCanvas.height);
			context?.drawImage(rendered, 0, 0);
			void this.compositor.setCanvas(mapCanvas);
			this.brushGhost.setMapSize(rendered.width);
		}
	}

	export function createNortantisClientRenderer(options: RendererFactoryOptions): NortantisClientRenderer {
		return new NortantisClientRenderer(options);
	}
}

if (typeof window === 'undefined') NortantisClient.startRenderWorker();
else (window as any).NortantisClientRenderer = {
	createNortantisClientRenderer: NortantisClient.createNortantisClientRenderer,
	NortantisClientRenderer: NortantisClient.NortantisClientRenderer,
	JAVA_RENDER_LAYER_ORDER: NortantisClient.JAVA_RENDER_LAYER_ORDER,
	ProjectRuntime: NortantisClient.ProjectRuntime
};
