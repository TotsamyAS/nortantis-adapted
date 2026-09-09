namespace NortantisClient {
	export class RoadDrawerPort {
		static draw(context: RasterContext, document: RendererDocument): void {
			const settings = document.settings;
			if (!settings?.drawRoads || !settings.roadStyle) return;
			context.save();
			context.translate(settings.borderPadding, settings.borderPadding);
			context.strokeStyle = StrokePort.rgbaCss(settings.roadColor);
			StrokePort.apply(context, settings.roadStyle, settings.resolution);
			for (const road of document.roads) {
				if (!road.points || road.points.length < 2) continue;
				const controlPoints = road.points.map(([x, y]) => ({ x, y }));
				const curve = CurveCreatorPort.createCurve(controlPoints, CurveCreatorPort.defaultDistanceBetweenPoints);
				StrokePort.drawPolyline(context, curve.length >= 2 ? curve : controlPoints);
			}
			context.restore();
		}
	}
}
