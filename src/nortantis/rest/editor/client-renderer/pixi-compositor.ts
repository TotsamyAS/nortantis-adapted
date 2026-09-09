namespace NortantisClient {
	export class PixiCompositor {
		readonly root: HTMLDivElement;
		private app: any = null;
		private initialization: Promise<void>;
		private layers = new Map<string, any>();
		private mapSprite: any = null;
		private currentTexture: any = null;
		private currentCanvas: HTMLCanvasElement | null = null;

		constructor(
			private readonly host: HTMLElement,
			private readonly logger: ((flag: string, event: string, payload?: Record<string, unknown>) => void) | null
		) {
			this.root = document.createElement('div');
			this.root.className = 'nortantis-client-renderer';
			host.append(this.root);
			this.initialization = this.initialize().catch(error => {
				this.root.hidden = true;
				this.logger?.('PIXI_RENDERER_LOGGING', 'initialize:error', { error: String(error) });
			});
		}

		private async initialize(): Promise<void> {
			const PIXI = (window as any).PIXI;
			if (!PIXI?.Application) {
				this.logger?.('PIXI_RENDERER_LOGGING', 'unavailable', {});
				return;
			}
			this.app = new PIXI.Application();
			await this.app.init({
				width: Math.max(1, this.host.clientWidth || 1),
				height: Math.max(1, this.host.clientHeight || 1),
				antialias: true,
				autoDensity: true,
				backgroundAlpha: 0,
				preference: 'webgl'
			});
			this.root.replaceChildren(this.app.canvas);
			for (const name of JAVA_RENDER_LAYER_ORDER) {
				const container = new PIXI.Container();
				container.label = name;
				this.layers.set(name, container);
				this.app.stage.addChild(container);
			}
			this.mapSprite = new PIXI.Sprite();
			this.layers.get('background')?.addChild(this.mapSprite);
			this.logger?.('PIXI_RENDERER_LOGGING', 'ready', { renderer: this.app.renderer?.type || 'webgl' });
		}

		ready(): Promise<void> { return this.initialization; }
		isReady(): boolean { return Boolean(this.app?.renderer && this.mapSprite); }
		getLayer(name: string): any { return this.layers.get(name) || null; }

		async setCanvas(canvas: HTMLCanvasElement): Promise<void> {
			await this.initialization;
			if (!this.app?.renderer) return;
			const PIXI = (window as any).PIXI;
			if (!PIXI?.Texture) return;
			if (this.app.renderer.width !== canvas.width || this.app.renderer.height !== canvas.height) this.app.renderer.resize(canvas.width, canvas.height);
			if (this.currentCanvas === canvas && this.currentTexture) {
				this.currentTexture.source.resize(canvas.width, canvas.height);
				this.currentTexture.source.update();
			} else {
				const previous = this.currentTexture;
				this.currentTexture = new PIXI.Texture({ source: new PIXI.CanvasSource({ resource: canvas }) });
				this.currentCanvas = canvas;
				this.mapSprite.texture = this.currentTexture;
				previous?.destroy?.(true);
			}
			this.mapSprite.position.set(0, 0);
			this.mapSprite.width = canvas.width;
			this.mapSprite.height = canvas.height;
			this.root.style.width = `${canvas.width}px`;
			this.root.style.height = `${canvas.height}px`;
			this.logger?.('PIXI_RENDERER_LOGGING', 'texture:replace', { width: canvas.width, height: canvas.height });
		}

		clear(): void {
			this.currentTexture?.destroy?.(true);
			this.currentTexture = null;
			this.currentCanvas = null;
			if (this.mapSprite) this.mapSprite.texture = (window as any).PIXI?.Texture?.EMPTY;
			for (const [name, layer] of this.layers) {
				if (name === 'background' || name === 'overlay') continue;
				layer.removeChildren?.();
			}
		}
	}
}
