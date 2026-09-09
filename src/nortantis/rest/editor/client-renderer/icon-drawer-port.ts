namespace NortantisClient {
	interface DecodedIcon {
		image: ImageData;
		contentMask: ImageData;
		shadingMask: ImageData;
	}

	export class IconDrawerPort {
		private cache = new Map<string, Map<string, Map<string, Promise<DecodedIcon | null>>>>();
		private cacheEntries = 0;
		private pixelCache = new WeakMap<RasterImage, ImageData>();

		async draw(
			context: RasterContext,
			document: RendererDocument,
			landTexture: RasterImage | null,
			landBackground: RasterImage | null,
			oceanTexture: RasterImage | null,
			landMask: RasterImage | null
		): Promise<void> {
			const settings = document.settings;
			if (!settings) return;
			const icons = document.icons;
			const decodedIcons = new Array<DecodedIcon | null>(icons.length);
			let cursor = 0;
			await Promise.all(Array.from({ length: Math.min(8, icons.length) }, async () => {
				while (cursor < icons.length) {
					const index = cursor++;
					decodedIcons[index] = icons[index].proceduralKind ? null : await this.decode(icons[index]);
				}
			}));
			const landPixels = this.cachedPixels(landTexture);
			const backgroundPixels = this.cachedPixels(landBackground);
			const oceanPixels = this.cachedPixels(oceanTexture);
			const landMaskPixels = this.cachedPixels(landMask);
			for (let index = 0; index < icons.length; index++) {
				const icon = icons[index];
				// v11 snapshots may still contain procedural markers. ProjectRuntime migrates them
				// to installed-art-pack images; if migration resources are unavailable, never draw
				// the old hand-written fallback artwork.
				if (icon.proceduralKind) continue;
				const decoded = decodedIcons[index];
				if (!decoded) continue;
				this.drawIcon(context, icon, decoded, settings, landPixels, backgroundPixels, oceanPixels, landMaskPixels);
			}
		}


		private decode(icon: IconModel): Promise<DecodedIcon | null> {
			if (!icon.imageBase64) return Promise.resolve(null);
			if (!icon.contentMaskBase64 || !icon.shadingMaskBase64) {
				return RasterImage.fromBase64(icon.imageBase64).then(image => {
					if (!image) return null;
					const source = image.imageData();
					const content = new ImageData(source.width, source.height);
					const shading = new ImageData(source.width, source.height);
					for (let offset = 0; offset < source.data.length; offset += 4) {
						const alpha = source.data[offset + 3];
						content.data[offset] = content.data[offset + 1] = content.data[offset + 2] = alpha;
						content.data[offset + 3] = 255;
						shading.data[offset] = shading.data[offset + 1] = shading.data[offset + 2] = 0;
						shading.data[offset + 3] = 255;
					}
					return { image: source, contentMask: content, shadingMask: shading };
				});
			}
			let byContent = this.cache.get(icon.imageBase64);
			if (!byContent) {
				byContent = new Map();
				this.cache.set(icon.imageBase64, byContent);
			}
			let byShading = byContent.get(icon.contentMaskBase64);
			if (!byShading) {
				byShading = new Map();
				byContent.set(icon.contentMaskBase64, byShading);
			}
			const existing = byShading.get(icon.shadingMaskBase64);
			if (existing) return existing;
			const promise = Promise.all([
				RasterImage.fromBase64(icon.imageBase64),
				RasterImage.fromBase64(icon.contentMaskBase64),
				RasterImage.fromBase64(icon.shadingMaskBase64)
			]).then(([image, contentMask, shadingMask]) => image && contentMask && shadingMask
				? { image: image.imageData(), contentMask: contentMask.imageData(), shadingMask: shadingMask.imageData() } : null);
			if (this.cacheEntries >= 512) {
				this.cache.clear();
				this.cacheEntries = 0;
				byContent = new Map();
				byShading = new Map();
				byContent.set(icon.contentMaskBase64, byShading);
				this.cache.set(icon.imageBase64, byContent);
			}
			byShading.set(icon.shadingMaskBase64, promise);
			this.cacheEntries += 1;
			return promise;
		}

		private cachedPixels(image: RasterImage | null): ImageData | null {
			if (!image) return null;
			const cached = this.pixelCache.get(image);
			if (cached) return cached;
			const pixels = image.imageData();
			this.pixelCache.set(image, pixels);
			return pixels;
		}

		private drawIcon(
			context: RasterContext,
			icon: IconModel,
			decoded: DecodedIcon,
			settings: RenderSettings,
			landPixels: ImageData | null,
			backgroundPixels: ImageData | null,
			oceanPixels: ImageData | null,
			landMaskPixels: ImageData | null
		): void {
			const x = Math.trunc(icon.centerX) - Math.trunc(icon.width / 2) + settings.borderPadding;
			const y = Math.trunc(icon.centerY) - Math.trunc(icon.height / 2) + settings.borderPadding;
			const width = Math.max(1, Math.round(icon.width));
			const height = Math.max(1, Math.round(icon.height));
			const clippedX = Math.max(0, x);
			const clippedY = Math.max(0, y);
			const clippedWidth = Math.min(x + width, context.canvas.width) - clippedX;
			const clippedHeight = Math.min(y + height, context.canvas.height) - clippedY;
			if (clippedWidth <= 0 || clippedHeight <= 0) return;
			const mapPixels = context.getImageData(clippedX, clippedY, clippedWidth, clippedHeight);
			const iconPixels = decoded.image;
			const contentPixels = decoded.contentMask;
			const shadingPixels = decoded.shadingMask;
			const sourceX = clippedX - x;
			const sourceY = clippedY - y;
			const maxX = clippedWidth;
			const maxY = clippedHeight;
			for (let py = 0; py < maxY; py += 1) {
				for (let px = 0; px < maxX; px += 1) {
					const dstOffset = (py * clippedWidth + px) * 4;
					const relativeX = px + sourceX;
					const relativeY = py + sourceY;
					const imageX = Math.max(0, Math.min(iconPixels.width - 1, Math.floor(relativeX * iconPixels.width / width)));
					const imageY = Math.max(0, Math.min(iconPixels.height - 1, Math.floor(relativeY * iconPixels.height / height)));
					const contentX = Math.max(0, Math.min(contentPixels.width - 1, Math.floor(relativeX * contentPixels.width / width)));
					const contentY = Math.max(0, Math.min(contentPixels.height - 1, Math.floor(relativeY * contentPixels.height / height)));
					const shadingX = Math.max(0, Math.min(shadingPixels.width - 1, Math.floor(relativeX * shadingPixels.width / width)));
					const shadingY = Math.max(0, Math.min(shadingPixels.height - 1, Math.floor(relativeY * shadingPixels.height / height)));
					const srcOffset = (imageY * iconPixels.width + imageX) * 4;
					const maskOffset = (contentY * contentPixels.width + contentX) * 4;
					const content = ImageHelperPort.gray(contentPixels.data, maskOffset) / 255;
					const shading = ImageHelperPort.gray(shadingPixels.data, (shadingY * shadingPixels.width + shadingX) * 4) / 255;
					const mapColor: Rgba = [mapPixels.data[dstOffset], mapPixels.data[dstOffset + 1], mapPixels.data[dstOffset + 2], mapPixels.data[dstOffset + 3]];
					const mapX = clippedX + px - settings.borderPadding;
					const mapY = clippedY + py - settings.borderPadding;
					const pixel = (data: ImageData | null, fallback: Rgba): Rgba => {
						if (!data || mapX < 0 || mapY < 0 || mapX >= data.width || mapY >= data.height) return fallback;
						const offset = (mapY * data.width + mapX) * 4;
						return [data.data[offset], data.data[offset + 1], data.data[offset + 2], data.data[offset + 3]];
					};
					const landColor = pixel(landPixels, mapColor);
					const landBackgroundColor = pixel(backgroundPixels, landColor);
					const oceanColor = pixel(oceanPixels, mapColor);
					const landMaskColor = pixel(landMaskPixels, [0, 0, 0, 0]);
					const isWater = landMaskColor[3] === 0 || (landMaskColor[0] + landMaskColor[1] + landMaskColor[2]) / 3 < 128;
					const decorationBackground = isWater ? oceanColor : landBackgroundColor;
					const bgColorNoIcons = icon.type === 'decorations' ? decorationBackground : landBackgroundColor;
					const landTextureColor = icon.type === 'decorations' ? decorationBackground : landColor;
					const linear = (weight: number, first: number, second: number): number => Math.trunc(weight * first + (1 - weight) * second);
					const background: Rgba = [
						linear(content, linear(shading, bgColorNoIcons[0], landTextureColor[0]), mapColor[0]),
						linear(content, linear(shading, bgColorNoIcons[1], landTextureColor[1]), mapColor[1]),
						linear(content, linear(shading, bgColorNoIcons[2], landTextureColor[2]), mapColor[2]),
						linear(content, linear(shading, bgColorNoIcons[3], landTextureColor[3]), mapColor[3])
					];
					const iconColor: Rgba = [iconPixels.data[srcOffset], iconPixels.data[srcOffset + 1], iconPixels.data[srcOffset + 2], iconPixels.data[srcOffset + 3]];
					const out = ImageHelperPort.sourceOver(background, iconColor);
					mapPixels.data[dstOffset] = out[0];
					mapPixels.data[dstOffset + 1] = out[1];
					mapPixels.data[dstOffset + 2] = out[2];
					mapPixels.data[dstOffset + 3] = out[3];
				}
			}
			context.putImageData(mapPixels, clippedX, clippedY);
		}
	}
}
