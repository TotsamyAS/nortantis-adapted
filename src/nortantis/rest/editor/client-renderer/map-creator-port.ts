namespace NortantisClient {
	interface DecodedRenderImages {
		land: RasterImage | null;
		landBase: RasterImage | null;
		landColoredBeforeIcons: RasterImage | null;
		ocean: RasterImage | null;
		mapBeforeText: RasterImage | null;
		textBackground: RasterImage | null;
		grunge: RasterImage | null;
		frayedBorderBlur: RasterImage | null;
		frayedBorderMask: RasterImage | null;
	}

	export class ClientMapCreator {
		private images: DecodedRenderImages | null = null;
		private fallbackMap: RasterImage | null = null;
		private iconDrawer = new IconDrawerPort();
		private textureTiles = new Map<string, RasterImage>();
		private terrainCache: {
			version: number;
			image: RasterImage;
			land: RasterImage;
			landBackground: RasterImage;
			oceanForIcons: RasterImage;
			landMask: RasterImage;
		} | null = null;

		constructor(private readonly logger: ((flag: string, event: string, payload?: Record<string, unknown>) => void) | null) {}

		async setFallbackMap(canvas: RasterCanvas): Promise<void> {
			if (!canvas.width || !canvas.height) return;
			this.fallbackMap = new RasterImage(canvas.width, canvas.height);
			this.fallbackMap.context.drawImage(canvas, 0, 0);
		}

		async loadImages(model: RenderImagesModel | null): Promise<void> {
			this.terrainCache = null;
			if (!model) { this.images = null; return; }
			const started = performance.now();
			const [land, landBase, landColoredBeforeIcons, ocean, mapBeforeText, textBackground, grunge, frayedBorderBlur, frayedBorderMask] = await Promise.all([
				RasterImage.fromBase64(model.land),
				RasterImage.fromBase64(model.landBase),
				RasterImage.fromBase64(model.landColoredBeforeIcons),
				RasterImage.fromBase64(model.ocean),
				RasterImage.fromBase64(model.mapBeforeText),
				RasterImage.fromBase64(model.textBackground),
				RasterImage.fromBase64(model.grunge),
				RasterImage.fromBase64(model.frayedBorderBlur),
				RasterImage.fromBase64(model.frayedBorderMask)
			]);
			this.images = { land, landBase, landColoredBeforeIcons, ocean, mapBeforeText, textBackground, grunge, frayedBorderBlur, frayedBorderMask };
			this.logger?.('CLIENT_IMAGE_HELPER_LOGGING', 'images:decoded', { durationMs: Math.round(performance.now() - started) });
		}

		async render(document: RendererDocument, changedCenterIds?: Set<number>): Promise<RasterImage> {
			const settings = document.settings;
			if (!settings) throw new Error('Render settings are unavailable');
			const started = performance.now();
			const output = this.createOutput(settings);
			if (!this.terrainCache || this.terrainCache.version !== document.terrainVersion) {
				this.terrainCache = this.renderTerrain(document);
			}
			const interior = this.terrainCache.image.clone();
			const landTexture = this.terrainCache.land;
			RiverDrawerPort.draw(interior.context, this.withoutBorder(document));
			RoadDrawerPort.draw(interior.context, this.withoutBorder(document));
			await this.iconDrawer.draw(
				interior.context,
				this.withoutBorder(document),
				landTexture,
				this.terrainCache.landBackground,
				this.terrainCache.oceanForIcons,
				this.terrainCache.landMask
			);
			TextDrawerPort.draw(interior.context, this.withoutBorder(document));
			output.context.clearRect(settings.borderPadding, settings.borderPadding, settings.interiorWidth, settings.interiorHeight);
			output.context.drawImage(interior.canvas, settings.borderPadding, settings.borderPadding);
			this.applyPostEffects(output, document);
			// The retained Java frame already contains border/grunge/fraying. Do not apply
			// those effects twice to its unchanged frame outside the map interior.
			const padding = settings.borderPadding;
			if (padding > 0 && this.fallbackMap?.width === output.width && this.fallbackMap.height === output.height) {
				for (const [x, y, width, height] of [[0,0,output.width,padding], [0,output.height-padding,output.width,padding],
					[0,padding,padding,settings.interiorHeight], [output.width-padding,padding,padding,settings.interiorHeight]]) {
					output.context.clearRect(x,y,width,height);
					output.context.drawImage(this.fallbackMap.canvas,x,y,width,height,x,y,width,height);
				}
			}
			this.logger?.('CLIENT_MAP_CREATOR_LOGGING', 'render:complete', {
				durationMs: Math.round(performance.now() - started),
				changedCenterCount: changedCenterIds?.size || 0,
				width: output.width,
				height: output.height
			});
			return output;
		}

		private renderTerrain(document: RendererDocument): {
			version: number;
			image: RasterImage;
			land: RasterImage;
			landBackground: RasterImage;
			oceanForIcons: RasterImage;
			landMask: RasterImage;
		} {
			const settings = document.settings!;
			const interior = new RasterImage(settings.interiorWidth, settings.interiorHeight);
			const landMask = this.createLandMask(document);
			const landAndLakeMask = this.createLandAndLakeMask(document);
			const regionIndex = settings.drawRegionColors ? this.createRegionIndex(document) : null;
			const serializedLand = document.regionVersion === 0 ? this.images?.land : null;
			const serializedLandBackground = document.regionVersion === 0
				? (settings.drawRegionColors ? this.images?.landColoredBeforeIcons : this.images?.land)
				: null;
			let generatedLand: RasterImage | null = null;
			const getGeneratedLand = (): RasterImage => generatedLand || (generatedLand = this.createLandTexture(document, regionIndex));
			// Java intentionally uses background.land for the icon shading texture, but
			// landColoredBeforeAddingIconColors for the no-icons background. They differ
			// around icons crossing region boundaries. Reuse the serialized exact pair
			// until a client-side region recolor makes those snapshots stale.
			const landTexture = serializedLand?.clone() || getGeneratedLand();
			const landBackground = serializedLandBackground?.clone() || getGeneratedLand().clone();
			const oceanForIcons = this.createOceanTexture(settings);
			interior.context.drawImage(oceanForIcons.canvas, 0, 0, interior.width, interior.height);
			this.drawLandTexture(interior, landTexture, landMask);
			const coastShading = this.createCoastShading(document);
			if (coastShading) {
				this.applyCoastShading(interior, document, coastShading, landMask, regionIndex, true);
				// IconDrawer needs the Java-equivalent background before solid region/coast lines and icons.
				// Keeping it separate prevents black coastline/region pixels from leaking through icon masks.
				this.applyCoastShading(landBackground, document, coastShading, landMask, regionIndex, false);
			}
			this.drawRegionBoundaries(interior.context, document);
			this.drawOceanEffects(interior, document, landMask, landAndLakeMask, oceanForIcons);
			this.drawCoastline(interior.context, document);
			return { version: document.terrainVersion, image: interior, land: landTexture, landBackground, oceanForIcons, landMask };
		}

		private withoutBorder(document: RendererDocument): RendererDocument {
			// Roads/rivers/text/icon models are serialized in interior pixel coordinates. Their ports read borderPadding.
			// Returning the same document is intentional; callers render into an interior-sized canvas and the ports use zero offset here.
			if (!document.settings || document.settings.borderPadding === 0) return document;
			const proxy = Object.create(document) as RendererDocument;
			proxy.settings = { ...document.settings, borderPadding: 0 };
			return proxy;
		}

		private createOutput(settings: RenderSettings): RasterImage {
			if (this.fallbackMap && this.fallbackMap.width === settings.mapWidth && this.fallbackMap.height === settings.mapHeight) return this.fallbackMap.clone();
			if (this.images?.mapBeforeText && this.images.mapBeforeText.width === settings.mapWidth && this.images.mapBeforeText.height === settings.mapHeight) return this.images.mapBeforeText.clone();
			const result = new RasterImage(settings.mapWidth, settings.mapHeight);
			result.context.fillStyle = StrokePort.rgbaCss(settings.oceanColor);
			result.context.fillRect(0, 0, settings.mapWidth, settings.mapHeight);
			return result;
		}

		private createLandMask(document: RendererDocument): RasterImage {
			const settings = document.settings!;
			const mask = new RasterImage(settings.interiorWidth, settings.interiorHeight);
			mask.context.fillStyle = '#fff';
			for (const center of document.centers.values()) {
				if (center.isWater) continue;
				this.fillCenterPieces(mask.context, center);
			}
			return mask;
		}

		private createLandAndLakeMask(document: RendererDocument): RasterImage {
			const settings = document.settings!;
			const mask = new RasterImage(settings.interiorWidth, settings.interiorHeight);
			mask.context.fillStyle = '#fff';
			for (const center of document.centers.values()) {
				if (center.isWater && !center.isLake) continue;
				this.fillCenterPieces(mask.context, center);
			}
			return mask;
		}

		private fillCenterPieces(context: RasterContext, center: CenterModel): void {
			// Canvas antialiasing leaves sub-pixel transparent seams when adjacent Voronoi
			// cells are filled independently. Java2D does not expose those seams, so seal
			// every filled polygon with the exact same paint.
			if (center.polygon && center.polygon.length >= 3) {
				context.beginPath();
				context.moveTo(center.polygon[0][0], center.polygon[0][1]);
				for (let index = 1; index < center.polygon.length; index += 1) context.lineTo(center.polygon[index][0], center.polygon[index][1]);
				context.closePath();
				this.fillAndSeal(context);
				return;
			}
			for (const piece of center.pieces || []) {
				if (!piece.points || piece.points.length < 3) continue;
				context.beginPath();
				context.moveTo(piece.points[0][0], piece.points[0][1]);
				for (let index = 1; index < piece.points.length; index += 1) context.lineTo(piece.points[index][0], piece.points[index][1]);
				context.closePath();
				this.fillAndSeal(context);
			}
		}

		private fillAndSeal(context: RasterContext): void {
			context.fill();
			context.save();
			context.strokeStyle = context.fillStyle;
			context.lineWidth = 1.45;
			context.lineJoin = 'round';
			context.lineCap = 'round';
			context.stroke();
			context.restore();
		}

		private createRegionIndex(document: RendererDocument): Int32Array {
			const settings = document.settings!;
			const encoded = new RasterImage(settings.interiorWidth, settings.interiorHeight);
			for (const center of document.centers.values()) {
				if (center.isWater || center.regionId == null) continue;
				const value = center.regionId + 1;
				encoded.context.fillStyle = `rgb(${value & 255},${(value >> 8) & 255},${(value >> 16) & 255})`;
				this.fillCenterPieces(encoded.context, center);
			}
			const pixels = encoded.context.getImageData(0, 0, encoded.width, encoded.height).data;
			const result = new Int32Array(encoded.width * encoded.height);
			for (let pixel = 0; pixel < result.length; pixel += 1) {
				const offset = pixel * 4;
				result[pixel] = (pixels[offset] | (pixels[offset + 1] << 8) | (pixels[offset + 2] << 16)) - 1;
			}
			return result;
		}

		private createLandTexture(document: RendererDocument, regionIndex: Int32Array | null): RasterImage {
			const settings = document.settings!;
			const source = (settings.drawRegionColors ? this.images?.landBase : this.images?.land) || this.images?.land || this.texturedTexture(settings.interiorWidth, settings.interiorHeight, settings.landColor, settings.backgroundRandomSeed, 17);
			if (!settings.drawRegionColors || !regionIndex) return source.clone();
			const colors = new Map<number, Rgba>();
			for (const region of document.regions.values()) colors.set(region.id, region.color);
			return ImageHelperPort.colorizeMulti(source, regionIndex, colors, settings.landColorizeAlgorithm);
		}

		private texturedTexture(width: number, height: number, color: Rgba, seed: string, salt: number): RasterImage {
			const target = new RasterImage(width, height);
			const key = `${color.join(',')}:${seed}:${salt}`;
			let tile = this.textureTiles.get(key);
			if (!tile) {
				tile = new RasterImage(96, 96);
				const data = tile.context.createImageData(tile.width, tile.height);
				const random = new JavaRandom(BigInt(seed || '1') ^ BigInt(salt * 104729));
				for (let y = 0; y < tile.height; y += 1) {
					for (let x = 0; x < tile.width; x += 1) {
						const offset = (y * tile.width + x) * 4;
						const grain = Math.round((random.nextDouble() - 0.5) * 18 + Math.sin((x + salt) * 0.29) * 2 + Math.sin((y - salt) * 0.19) * 2);
						data.data[offset] = Math.max(0, Math.min(255, color[0] + grain));
						data.data[offset + 1] = Math.max(0, Math.min(255, color[1] + grain));
						data.data[offset + 2] = Math.max(0, Math.min(255, color[2] + grain));
						data.data[offset + 3] = color[3];
					}
				}
				tile.context.putImageData(data, 0, 0);
				this.textureTiles.set(key, tile);
			}
			const pattern = target.context.createPattern(tile.canvas as CanvasImageSource, 'repeat');
			target.context.fillStyle = pattern || StrokePort.rgbaCss(color);
			target.context.fillRect(0, 0, width, height);
			return target;
		}

		private createOceanTexture(settings: RenderSettings): RasterImage {
			const ocean = this.images?.ocean;
			if (!ocean) return this.texturedTexture(settings.interiorWidth, settings.interiorHeight, settings.oceanColor, settings.backgroundRandomSeed, 29);
			const target = new RasterImage(settings.interiorWidth, settings.interiorHeight);
			target.context.drawImage(ocean.canvas, 0, 0, target.width, target.height);
			return target;
		}

		private drawLandTexture(target: RasterImage, land: RasterImage, mask: RasterImage): void {
			const layer = new RasterImage(target.width, target.height);
			layer.context.drawImage(land.canvas, 0, 0, target.width, target.height);
			layer.context.globalCompositeOperation = 'destination-in';
			layer.context.drawImage(mask.canvas, 0, 0);
			layer.context.globalCompositeOperation = 'source-over';
			target.context.drawImage(layer.canvas, 0, 0);
		}

		private createCoastShading(document: RendererDocument): RasterImage | null {
			const settings = document.settings!;
			const blurLevel = Math.trunc(settings.coastShadingLevel * settings.constants.sizeMultiplier);
			if (blurLevel <= 0) return null;
			const edgeMask = this.createEdgeMask(document, (edge) => edge.coast || edge.lakeShore || (settings.drawRegionBoundaries && edge.regionBoundary), settings.constants.sizeMultiplier);
			let scale = settings.constants.coastlineShadingScale
				* convolutionScale(settings.coastShadingLevel, settings.constants.sizeMultiplier)
				* coastlineStrokeCompensation(settings.constants.sizeMultiplier);
			// MapCreator scales the grayscale blur by coastShadingColor alpha before
			// tinting it with the per-region darkening color. Without this, translucent
			// coast shading becomes much too dark in region-color mode.
			if (settings.drawRegionBoundaries && settings.drawRegionColors) scale *= settings.coastShadingColor[3] / 255;
			return ImageHelperPort.blurAndScale(edgeMask, blurLevel, scale);
		}

		private applyCoastShading(
			target: RasterImage,
			document: RendererDocument,
			blur: RasterImage,
			landMask: RasterImage,
			regionIndex: Int32Array | null,
			clipToLand: boolean
		): void {
			const settings = document.settings!;
			const shading = clipToLand ? this.clipMaskTo(blur, landMask) : blur;
			if (settings.drawRegionBoundaries && settings.drawRegionColors && regionIndex) {
				this.applyRegionShading(target.context, shading, regionIndex, document, settings.constants.regionBlurColorScale);
			} else ImageHelperPort.applyColorMask(target.context, shading, settings.coastShadingColor);
		}

		private applyRegionShading(context: RasterContext, mask: RasterImage, regionIndex: Int32Array, document: RendererDocument, scale: number): void {
			const map = context.getImageData(0, 0, mask.width, mask.height);
			const maskData = mask.context.getImageData(0, 0, mask.width, mask.height);
			for (let pixel = 0; pixel < regionIndex.length; pixel += 1) {
				const region = document.regions.get(regionIndex[pixel]);
				if (!region) continue;
				const offset = pixel * 4;
				const alpha = ImageHelperPort.gray(maskData.data, offset);
				if (!alpha) continue;
				const color: Rgba = [Math.trunc(region.color[0] * scale), Math.trunc(region.color[1] * scale), Math.trunc(region.color[2] * scale), alpha];
				const dst: Rgba = [map.data[offset], map.data[offset + 1], map.data[offset + 2], map.data[offset + 3]];
				const out = ImageHelperPort.sourceOver(dst, color);
				map.data[offset] = out[0]; map.data[offset + 1] = out[1]; map.data[offset + 2] = out[2]; map.data[offset + 3] = out[3];
			}
			context.putImageData(map, 0, 0);
		}

		private drawRegionBoundaries(context: RasterContext, document: RendererDocument): void {
			const settings = document.settings!;
			if (!settings.drawRegionBoundaries || !settings.regionBoundaryStyle) return;
			context.save();
			for (const edge of document.edges.values()) {
				if (!edge.regionBoundary || edge.points.length < 2) continue;
				StrokePort.drawPolyline(context, edge.points, settings.regionBoundaryColor, settings.regionBoundaryStyle, settings.resolution);
			}
			context.restore();
		}

		private drawOceanEffects(target: RasterImage, document: RendererDocument, landMask: RasterImage, landAndLakeMask: RasterImage, oceanForIcons?: RasterImage): void {
			const settings = document.settings!;
			const sizeMultiplier = settings.constants.sizeMultiplierRounded;
			const allowed = settings.drawOceanEffectsInLakes ? ImageHelperPort.invertMask(landMask) : ImageHelperPort.invertMask(landAndLakeMask);
			if (settings.oceanWavesLevel > 0 && settings.oceanWavesType !== 'None') {
				let waveMask: RasterImage | null = null;
				if (settings.oceanWavesType === 'Ripples') {
					const coast = this.createEdgeMask(document, (edge) => edge.coast || (settings.drawOceanEffectsInLakes && edge.lakeShore), sizeMultiplier);
					const kernel = ImageHelperPort.createPositiveSincKernel(Math.max(1, Math.trunc(settings.oceanWavesLevel * sizeMultiplier)), 1 / Math.max(1e-9, sizeMultiplier));
					const scale = settings.constants.coastlineShadingScale * convolutionScale(settings.oceanWavesLevel, sizeMultiplier) * coastlineStrokeCompensation(sizeMultiplier);
					waveMask = ImageHelperPort.convolveGrayscaleThenScale(coast, kernel, scale);
				} else if (settings.oceanWavesType === 'ConcentricWaves' || settings.oceanWavesType === 'FadingConcentricWaves') {
					waveMask = this.createConcentricWavesMask(document);
				}
				if (waveMask) {
					const clipped = this.clipMaskTo(waveMask, allowed);
					ImageHelperPort.applyColorMask(target.context, clipped, settings.oceanWavesColor);
					if (oceanForIcons) ImageHelperPort.applyColorMask(oceanForIcons.context, clipped, settings.oceanWavesColor);
				}
			}
			if (settings.oceanShadingLevel > 0) {
				const coast = this.createEdgeMask(document, (edge) => edge.coast || (settings.drawOceanEffectsInLakes && edge.lakeShore), sizeMultiplier);
				const scale = settings.constants.coastlineShadingScale * convolutionScale(settings.oceanShadingLevel, sizeMultiplier) * coastlineStrokeCompensation(sizeMultiplier);
				const shading = ImageHelperPort.blurAndScale(coast, Math.trunc(settings.oceanShadingLevel * sizeMultiplier), scale);
				const clipped = this.clipMaskTo(shading, allowed);
				ImageHelperPort.applyColorMask(target.context, clipped, settings.oceanShadingColor);
				if (oceanForIcons) ImageHelperPort.applyColorMask(oceanForIcons.context, clipped, settings.oceanShadingColor);
			}
		}

		private createConcentricWavesMask(document: RendererDocument): RasterImage {
			const settings = document.settings!;
			const mask = new RasterImage(settings.interiorWidth, settings.interiorHeight);
			const lineWidth = settings.constants.concentricWaveLineWidth * settings.constants.sizeMultiplierRounded;
			const gap = settings.constants.concentricWaveWidthBetweenWaves * settings.constants.sizeMultiplierRounded;
			const coast = [...document.edges.values()].filter((edge) => edge.coast || (settings.drawOceanEffectsInLakes && edge.lakeShore));
			mask.context.strokeStyle = '#fff';
			mask.context.lineCap = 'round';
			mask.context.lineJoin = 'round';
			const count = Math.max(0, settings.concentricWaveCount);
			const lastOpacity = !settings.fadeConcentricWaves || count === 1 ? 1 : count === 2 ? 0.35 : count === 3 ? 0.22 : 0.2;
			// Java draws from the outer wave inward, clearing the inside of every ring.
			for (let wave = count; wave >= 1; wave--) {
				const width = wave * (gap + lineWidth);
				const progress = count <= 1 ? 0 : (wave - 1) / (count - 1);
				const level = Math.trunc(255 * (progress * lastOpacity + 1 - progress));
				mask.context.strokeStyle = `rgb(${level},${level},${level})`;
				mask.context.lineWidth = width;
				for (const edge of coast) StrokePort.drawPolyline(mask.context, edge.points);
				mask.context.strokeStyle = '#000';
				mask.context.lineWidth = Math.max(0.01, width - lineWidth);
				for (const edge of coast) StrokePort.drawPolyline(mask.context, edge.points);
			}
			return mask;
		}

		private drawCoastline(context: RasterContext, document: RendererDocument): void {
			const settings = document.settings!;
			context.save();
			context.strokeStyle = StrokePort.rgbaCss(settings.coastlineColor);
			context.lineWidth = Math.max(1, settings.coastlineWidth * settings.constants.sizeMultiplier);
			context.lineCap = 'round';
			context.lineJoin = 'round';
			for (const edge of document.edges.values()) if ((edge.coast || edge.lakeShore) && edge.points.length >= 2) StrokePort.drawPolyline(context, edge.points);
			context.restore();
		}

		private createEdgeMask(document: RendererDocument, predicate: (edge: EdgeModel) => boolean, width: number): RasterImage {
			const settings = document.settings!;
			const mask = new RasterImage(settings.interiorWidth, settings.interiorHeight);
			mask.context.strokeStyle = '#fff';
			mask.context.lineWidth = Math.max(1, width);
			mask.context.lineCap = 'round';
			mask.context.lineJoin = 'round';
			for (const edge of document.edges.values()) if (predicate(edge) && edge.points.length >= 2) StrokePort.drawPolyline(mask.context, edge.points);
			return mask;
		}

		private clipMaskTo(mask: RasterImage, allowedMask: RasterImage): RasterImage {
			return ImageHelperPort.multiplyMask(mask, allowedMask);
		}

		private applyPostEffects(output: RasterImage, document: RendererDocument): void {
			const settings = document.settings!;
			// Java's grunge and fraying images are grayscale masks, not colored layers.
			if (settings.drawGrunge && settings.grungeWidth > 0) {
				if (this.images?.grunge) ImageHelperPort.applyColorMask(output.context, this.images.grunge, settings.frayedBorderColor);
				else this.applyProceduralGrunge(output, settings);
			}
			if (settings.frayedBorder) {
				if (this.images?.frayedBorderBlur) ImageHelperPort.applyColorMask(output.context, this.images.frayedBorderBlur, settings.frayedBorderColor);
				if (this.images?.frayedBorderMask) {
					const pixels = output.imageData();
					const mask = this.images.frayedBorderMask.imageData();
					for (let y = 0; y < Math.min(output.height, mask.height); y++) {
						for (let x = 0; x < Math.min(output.width, mask.width); x++) {
							const offset = (y * output.width + x) * 4;
							pixels.data[offset + 3] = Math.min(pixels.data[offset + 3], 255 - ImageHelperPort.gray(mask.data, (y * mask.width + x) * 4));
						}
					}
					output.putImageData(pixels);
				}
			}
		}

		private applyProceduralGrunge(output: RasterImage, settings: RenderSettings): void {
			const context = output.context;
			const key = `grunge:${settings.backgroundRandomSeed}`;
			let tile = this.textureTiles.get(key);
			if (!tile) {
				tile = new RasterImage(128, 128);
				const data = tile.context.createImageData(tile.width, tile.height);
				const random = new JavaRandom(BigInt(settings.backgroundRandomSeed || '1') ^ 0x9e3779b97f4a7c15n);
				for (let pixel = 0; pixel < tile.width * tile.height; pixel += 1) {
					const offset = pixel * 4;
					const speck = random.nextDouble();
					const shade = 80 + Math.round(random.nextDouble() * 95);
					data.data[offset] = shade; data.data[offset + 1] = shade; data.data[offset + 2] = shade;
					data.data[offset + 3] = speck > 0.965 ? 115 : speck > 0.82 ? 30 : 8;
				}
				tile.context.putImageData(data, 0, 0);
				this.textureTiles.set(key, tile);
			}
			context.save();
			context.globalCompositeOperation = 'multiply';
			const pattern = context.createPattern(tile.canvas as CanvasImageSource, 'repeat');
			if (pattern) { context.globalAlpha = 0.13; context.fillStyle = pattern; context.fillRect(0, 0, output.width, output.height); }
			context.globalCompositeOperation = 'source-over';
			context.globalAlpha = 1;
			const edgeWidth = Math.max(16, Math.min(Math.min(output.width, output.height) * 0.18, settings.grungeWidth * Math.max(0.12, settings.resolution * 0.22)));
			const edgeColor = 'rgba(72,48,28,0.20)';
			const transparent = 'rgba(72,48,28,0)';
			const top = context.createLinearGradient(0, 0, 0, edgeWidth); top.addColorStop(0, edgeColor); top.addColorStop(1, transparent); context.fillStyle = top; context.fillRect(0, 0, output.width, edgeWidth);
			const bottom = context.createLinearGradient(0, output.height, 0, output.height - edgeWidth); bottom.addColorStop(0, edgeColor); bottom.addColorStop(1, transparent); context.fillStyle = bottom; context.fillRect(0, output.height - edgeWidth, output.width, edgeWidth);
			const left = context.createLinearGradient(0, 0, edgeWidth, 0); left.addColorStop(0, edgeColor); left.addColorStop(1, transparent); context.fillStyle = left; context.fillRect(0, 0, edgeWidth, output.height);
			const right = context.createLinearGradient(output.width, 0, output.width - edgeWidth, 0); right.addColorStop(0, edgeColor); right.addColorStop(1, transparent); context.fillStyle = right; context.fillRect(output.width - edgeWidth, 0, edgeWidth, output.height);
			context.restore();
		}
	}
}
