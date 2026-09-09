namespace NortantisClient {
	export const JAVA_RENDER_LAYER_ORDER = [
		'background',
		'land-water',
		'coast-shading',
		'regions',
		'region-boundaries',
		'rivers',
		'ocean-shading',
		'coastline',
		'roads',
		'icons',
		'text',
		'post-effects',
		'overlay'
	] as const;

	export const JAVA_REFERENCE_CLASSES = {
		mapCreator: 'nortantis.MapCreator',
		worldGraph: 'nortantis.WorldGraph',
		curveCreator: 'nortantis.CurveCreator',
		imageHelper: 'nortantis.platform.ImageHelper',
		roadDrawer: 'nortantis.RoadDrawer',
		riverDrawer: 'nortantis.RiverDrawer',
		iconDrawer: 'nortantis.IconDrawer',
		textDrawer: 'nortantis.TextDrawer',
		awtPainter: 'nortantis.platform.awt.AwtPainter'
	} as const;

	export function convolutionScale(kernelSize: number, sizeMultiplier: number): number {
		if (kernelSize <= 0 || sizeMultiplier <= 0) return 1;
		const referenceSize = Math.trunc(15 * sizeMultiplier);
		const currentSize = Math.trunc(kernelSize * sizeMultiplier);
		if (referenceSize <= 0 || currentSize <= 0) return 1;
		return ImageHelperPort.getGaussianMode(referenceSize) / ImageHelperPort.getGaussianMode(currentSize);
	}

	export function coastlineStrokeCompensation(targetStrokeWidth: number): number {
		return targetStrokeWidth >= 1 ? 1 : targetStrokeWidth;
	}
}
