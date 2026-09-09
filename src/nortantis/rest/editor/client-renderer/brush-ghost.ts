namespace NortantisClient {
	export class BrushGhostController {
		private graphics: any = null;
		private metadata: Record<string, any> | null = null;
		private mapWidth = 0;
		private ready = false;

		constructor(
			private readonly compositor: PixiCompositor,
			private readonly logger: ((flag: string, event: string, payload?: Record<string, unknown>) => void) | null
		) {}

		async initialize(): Promise<void> {
			await this.compositor.ready();
			const PIXI = (window as any).PIXI;
			if (!PIXI?.Graphics) return;
			this.graphics = new PIXI.Graphics();
			this.compositor.getLayer('overlay')?.addChild(this.graphics);
			this.ready = true;
		}

		setMetadata(metadata: Record<string, any> | null): void {
			this.metadata = metadata;
		}

		setMapSize(width: number): void {
			this.mapWidth = width;
		}

		clear(): void {
			this.graphics?.clear?.();
		}

		render(payload: BrushGhostPayload): void {
			if (!this.ready || !this.graphics || !this.metadata) return;
			const metadata = this.metadata;
			const previewWidth = this.mapWidth || Number(metadata.previewWidth || 0);
			const previewHeight = Number(metadata.previewHeight || previewWidth);
			const projectWidth = Number(metadata.width || 0);
			const projectHeight = Number(metadata.height || projectWidth);
			if (!previewWidth || !previewHeight || !projectWidth || !projectHeight) return;
			// Exactly the same project->preview transform the legacy SVG brush used.
			const projectToPreview = (point: Point): Point => ({
				x: (point.x / projectWidth) * previewWidth,
				y: (point.y / projectHeight) * previewHeight
			});
			const center = projectToPreview(payload.projectPoint);
			const radius = (payload.radius / projectWidth) * previewWidth;
			this.graphics.clear();
			// Deliberately no Voronoi/piece fill. Patch 2/3 produced the triangular ghost by filling those pieces.
			this.graphics.circle(center.x, center.y, radius);
			this.graphics.fill({ color: 0xffe9a9, alpha: 0.055 });
			this.graphics.stroke({ color: 0xffe9a9, alpha: 0.98, width: 2.0 });
			for (const edge of payload.edges || []) {
				const points = edge.points.map(([x, y]) => projectToPreview({ x, y }));
				const first = points[0];
				if (!first || points.length < 2) continue;
				this.graphics.moveTo(first.x, first.y);
				for (let index = 1; index < points.length; index += 1) {
					const point = points[index];
					if (point) this.graphics.lineTo(point.x, point.y);
				}
				this.graphics.stroke({
					color: edge.internal ? 0xffe9a9 : 0xfff4c4,
					alpha: edge.internal ? 0.28 : 0.96,
					width: edge.internal ? 0.8 : 2.2
				});
			}
			this.logger?.('BRUSH_GHOST_LOGGING', 'render', {
				tool: payload.tool,
				mode: payload.mode,
				radius,
				edgeCount: payload.edges?.length || 0
			});
		}
	}
}
