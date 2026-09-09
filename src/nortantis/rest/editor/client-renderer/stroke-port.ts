namespace NortantisClient {
	export class StrokePort {
		static apply(context: RasterContext, stroke: StrokeModel | null, resolutionScale: number): void {
			if (!stroke) {
				context.lineWidth = Math.max(1, resolutionScale);
				context.lineCap = 'round';
				context.lineJoin = 'round';
				context.setLineDash([]);
				return;
			}
			if (stroke.type === 'Solid') {
				context.lineWidth = stroke.width * resolutionScale;
				context.lineCap = 'round';
				context.lineJoin = 'round';
				context.setLineDash([]);
				return;
			}
			const scale = resolutionScale * stroke.width;
			if (stroke.type === 'Dashes') {
				context.lineWidth = stroke.width * resolutionScale;
				context.lineCap = 'butt';
				context.lineJoin = 'round';
				context.setLineDash([6 * scale, 3 * scale]);
				return;
			}
			if (stroke.type === 'Rounded_Dashes') {
				context.lineWidth = stroke.width * resolutionScale;
				context.lineCap = 'round';
				context.lineJoin = 'round';
				context.setLineDash([6 * scale, 4 * scale]);
				return;
			}
			const dotScale = 3.9 / 2.7;
			context.lineWidth = stroke.width * resolutionScale * dotScale;
			context.lineCap = 'round';
			context.lineJoin = 'round';
			context.setLineDash([0.00001, 2 * scale * dotScale]);
		}

		static rgbaCss(color: Rgba): string {
			return `rgba(${color[0]},${color[1]},${color[2]},${color[3] / 255})`;
		}

		static drawPolyline(context: RasterContext, points: PointTuple[] | Point[], color?: Rgba, stroke?: StrokeModel | null, resolutionScale = 1): void {
			if (!points || points.length < 2) return;
			if (stroke !== undefined) this.apply(context, stroke, resolutionScale);
			if (color) context.strokeStyle = this.rgbaCss(color);
			context.beginPath();
			for (let index = 0; index < points.length; index += 1) {
				const item = points[index] as PointTuple | Point;
				const x = Array.isArray(item) ? item[0] : item.x;
				const y = Array.isArray(item) ? item[1] : item.y;
				if (index === 0) context.moveTo(x, y);
				else context.lineTo(x, y);
			}
			context.stroke();
		}
	}
}
