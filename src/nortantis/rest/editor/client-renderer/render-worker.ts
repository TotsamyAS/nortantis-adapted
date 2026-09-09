namespace NortantisClient {
	export type RenderWorkerCommand =
		| { type: 'load'; model: RenderModel; base: ImageBitmap }
		| { type: 'operation'; operation: RendererOperation; render?: boolean }
		| { type: 'render' }
		| { type: 'delta'; delta: RenderDelta }
		| { type: 'reconcile'; delta: RenderDelta; operations: RendererOperation[] }
		| { type: 'replay'; model: RenderModel; operations: RendererOperation[] };

	// The same compiled bundle runs in a dedicated worker. No DOM/Pixi dependency there.
	export function startRenderWorker(): void {
		const scope = globalThis as unknown as DedicatedWorkerGlobalScope;
		const document = new RendererDocument();
		const creator = new ClientMapCreator(null);
		let sequence = 0;
		let renderedSequence = 0;
		let busy = false;
		let scheduled = false;
		let ready = false;
		let renderRequested = false;
		let commands = Promise.resolve();
		const schedule = () => {
			if (scheduled || busy || !ready || !renderRequested) return;
			scheduled = true;
			setTimeout(async () => {
				scheduled = false;
				if (!renderRequested) return;
				renderRequested = false;
				busy = true;
				const frameSequence = sequence;
				const started = performance.now();
				try {
					const image = await creator.render(document);
					if (frameSequence === sequence) {
						const bitmap = (image.canvas as OffscreenCanvas).transferToImageBitmap();
						scope.postMessage({ type: 'frame', sequence: frameSequence, bitmap, durationMs: performance.now() - started }, [bitmap]);
						renderedSequence = frameSequence;
					}
				} catch (error) {
					ready = false;
					scope.postMessage({ type: 'error', error: String(error) });
				} finally {
					busy = false;
					if (renderRequested) schedule();
				}
			}, 0);
		};
		scope.onmessage = (event: MessageEvent<RenderWorkerCommand & { sequence: number }>) => {
			const message = event.data;
			// Mark an in-flight render stale immediately, even while image decoding is pending.
			sequence = message.sequence;
			commands = commands.then(async () => {
				if (message.type === 'load') {
					ready = false;
					document.load(message.model);
					try {
						await creator.loadImages(message.model.images);
						const base = new RasterImage(message.base.width, message.base.height);
						base.context.drawImage(message.base, 0, 0);
						await creator.setFallbackMap(base.canvas);
					} finally { message.base.close(); }
					ready = true;
				} else if (message.type === 'operation') { document.applyLocalOperation(message.operation); if (message.render !== false) renderRequested = true; }
				else if (message.type === 'render') renderRequested = true;
				else if (message.type === 'delta') { document.mergeDelta(message.delta); renderRequested = true; }
				else if (message.type === 'reconcile') { document.reconcileDelta(message.delta, message.operations); renderRequested = true; }
				else if (message.type === 'replay') {
					document.load(message.model);
					for (const operation of message.operations) document.applyLocalOperation(operation);
					renderRequested = true;
				}
				if (message.type === 'load') renderRequested = true;
				schedule();
			}).catch(error => {
				ready = false;
				scope.postMessage({ type: 'error', error: String(error) });
			});
		};
	}

	export class RenderWorkerClient {
		private readonly worker: Worker;
		private sequence = 0;
		private presentedSequence = 0;
		private disposed = false;
		private waiters: { sequence: number; resolve: () => void; reject: (error: Error) => void }[] = [];
		constructor(url: string, onFrame: (bitmap: ImageBitmap, durationMs: number) => void, onError: (error: Error) => void) {
			this.worker = new Worker(url);
			this.worker.onmessage = event => {
				const message = event.data;
				if (message.type === 'frame') {
					if (this.disposed || message.sequence <= this.presentedSequence) { message.bitmap.close(); return; }
					this.presentedSequence = message.sequence;
					try { onFrame(message.bitmap, message.durationMs); }
					finally { message.bitmap.close(); }
					this.waiters = this.waiters.filter(waiter => {
						if (waiter.sequence > message.sequence) return true;
						waiter.resolve(); return false;
					});
				} else if (message.type === 'error') fail(new Error(message.error));
			};
			const fail = (error: Error) => {
				if (this.disposed) return;
				this.dispose(error);
				onError(error);
			};
			this.worker.onerror = event => fail(new Error(event.message || 'Client render worker failed'));
			this.worker.onmessageerror = () => fail(new Error('Invalid client render worker response'));
		}
		async load(model: RenderModel, canvas: HTMLCanvasElement): Promise<void> {
			const base = await createImageBitmap(canvas);
			if (this.disposed) { base.close(); throw new Error('Renderer disposed'); }
			const sequence = ++this.sequence;
			const complete = new Promise<void>((resolve, reject) => this.waiters.push({ sequence, resolve, reject }));
			this.worker.postMessage({ type: 'load', model, base, sequence }, [base]);
			return complete;
		}
		post(command: RenderWorkerCommand): Promise<void> {
			if (this.disposed) return Promise.reject(new Error('Renderer disposed'));
			const sequence = ++this.sequence;
			const complete = new Promise<void>((resolve, reject) => this.waiters.push({ sequence, resolve, reject }));
			this.worker.postMessage({ ...command, sequence });
			return complete;
		}
		postState(command: RenderWorkerCommand): void {
			if (this.disposed) return;
			const sequence = ++this.sequence;
			this.worker.postMessage({ ...command, sequence });
		}
		dispose(error = new Error('Renderer disposed')): void {
			this.disposed = true;
			this.worker.terminate();
			for (const waiter of this.waiters) waiter.reject(error);
			this.waiters = [];
		}
	}
}
