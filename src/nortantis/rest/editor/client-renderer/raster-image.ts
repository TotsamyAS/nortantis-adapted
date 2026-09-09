namespace NortantisClient {
	export class RasterImage {
		readonly canvas: RasterCanvas;
		readonly context: RasterContext;

		constructor(width: number, height: number) {
			this.canvas = typeof document === 'undefined' ? new OffscreenCanvas(width, height) : document.createElement('canvas');
			this.canvas.width = Math.max(1, Math.trunc(width));
			this.canvas.height = Math.max(1, Math.trunc(height));
			const context = this.canvas.getContext('2d', { willReadFrequently: true }) as RasterContext | null;
			if (!context) throw new Error('2D canvas unavailable');
			this.context = context;
		}

		get width(): number { return this.canvas.width; }
		get height(): number { return this.canvas.height; }

		clear(): void {
			this.context.clearRect(0, 0, this.width, this.height);
		}

		clone(): RasterImage {
			const result = new RasterImage(this.width, this.height);
			result.context.drawImage(this.canvas, 0, 0);
			return result;
		}

		imageData(rect?: Rect): ImageData {
			if (!rect) return this.context.getImageData(0, 0, this.width, this.height);
			return this.context.getImageData(Math.trunc(rect.x), Math.trunc(rect.y), Math.trunc(rect.width), Math.trunc(rect.height));
		}

		putImageData(data: ImageData, x = 0, y = 0): void {
			this.context.putImageData(data, Math.trunc(x), Math.trunc(y));
		}

		static async fromBase64(base64: string | null): Promise<RasterImage | null> {
			if (!base64) return null;
			const blob = RasterImage.base64ToBlob(base64, 'image/png');
			let source: CanvasImageSource;
			let width: number;
			let height: number;
			if (typeof createImageBitmap === 'function') {
				const bitmap = await createImageBitmap(blob);
				source = bitmap;
				width = bitmap.width;
				height = bitmap.height;
			} else {
				const objectUrl = URL.createObjectURL(blob);
				try {
					const image = await new Promise<HTMLImageElement>((resolve, reject) => {
						const element = new Image();
						element.onload = () => resolve(element);
						element.onerror = reject;
						element.src = objectUrl;
					});
					source = image;
					width = image.naturalWidth;
					height = image.naturalHeight;
				} finally {
					URL.revokeObjectURL(objectUrl);
				}
			}
			const result = new RasterImage(width, height);
			result.context.drawImage(source, 0, 0);
			(source as ImageBitmap).close?.();
			return result;
		}

		static base64ToBlob(base64: string, contentType: string): Blob {
			const binary = atob(base64);
			const bytes = new Uint8Array(binary.length);
			for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
			return new Blob([bytes], { type: contentType });
		}
	}
}
