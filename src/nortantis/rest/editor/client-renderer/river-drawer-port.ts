namespace NortantisClient {
	export class RiverDrawerPort {
		static draw(context: RasterContext, document: RendererDocument): void {
			const settings = document.settings;
			if (!settings) return;
			context.save();
			context.translate(settings.borderPadding, settings.borderPadding);
			context.strokeStyle = StrokePort.rgbaCss(settings.riverColor);
			context.lineCap = 'round';
			context.lineJoin = 'round';
			for (const river of document.rivers) this.drawRiver(context, river, document);
			context.restore();
		}

		private static drawRiver(context: RasterContext, river: RiverModel, document: RendererDocument): void {
			const nodes = river.nodes || [];
			if (nodes.length < 2 || !document.settings) return;
			const segmentCount = nodes.length - 1;
			for (let segmentIndex = 0; segmentIndex < segmentCount; segmentIndex += 1) {
				const currentWidth = this.calcWidth(nodes[segmentIndex].widthLevelToNext, document.settings.resolution);
				const fromWidth = segmentIndex === 0
					? this.findJunctionWidth(river, nodes[0], currentWidth, document)
					: this.calcWidth(nodes[segmentIndex - 1].widthLevelToNext, document.settings.resolution);
				const toWidth = segmentIndex === segmentCount - 1
					? this.findJunctionWidth(river, nodes[segmentCount], currentWidth, document)
					: this.calcWidth(nodes[segmentIndex + 1].widthLevelToNext, document.settings.resolution);
				const path = this.buildSegmentPath(nodes, segmentIndex, document);
				this.drawSmoothTransition(context, path, fromWidth, currentWidth, toWidth);
			}
		}

		private static calcWidth(level: number, resolution: number): number {
			return resolution * Math.sqrt(Math.max(0, level) * 0.5);
		}

		private static findJunctionWidth(current: RiverModel, endpoint: RiverNodeModel, fallback: number, document: RendererDocument): number {
			const entries: Array<{ width: number; current: boolean; order: number }> = [];
			for (let index = 0; index < document.rivers.length; index += 1) {
				const river = document.rivers[index];
				if (!river.nodes || river.nodes.length < 2) continue;
				const first = river.nodes[0];
				const last = river.nodes[river.nodes.length - 1];
				let level: number | null = null;
				if (Math.hypot(first.x - endpoint.x, first.y - endpoint.y) < 1e-5) level = first.widthLevelToNext;
				else if (Math.hypot(last.x - endpoint.x, last.y - endpoint.y) < 1e-5) level = river.nodes[river.nodes.length - 2].widthLevelToNext;
				if (level != null) entries.push({ width: level, current: river === current, order: index });
			}
			if (entries.length <= 1) return fallback;
			entries.sort((a, b) => b.width - a.width || a.order - b.order);
			const currentIndex = entries.findIndex((entry, index) => index < 2 && entry.current);
			if (currentIndex < 0) return fallback;
			const partner = entries[currentIndex === 0 ? 1 : 0];
			return this.calcWidth(partner.width, document.settings?.resolution || 1);
		}

		private static buildSegmentPath(nodes: RiverNodeModel[], segmentIndex: number, document: RendererDocument): Point[] {
			const settings = document.settings!;
			const start = nodes[segmentIndex];
			const end = nodes[segmentIndex + 1];
			const segmentCount = nodes.length - 1;
			const isEndSegment = segmentIndex === 0 || segmentIndex === segmentCount - 1;
			const edge = document.edges.get(start.edgeIndexToNext);
			const edgePoints = edge?.points;
			if (!isEndSegment && edgePoints && edgePoints.length >= 2) {
				const first = edgePoints[0]!;
				const last = edgePoints[edgePoints.length - 1]!;
				const forward = Math.hypot(first[0] - start.x, first[1] - start.y)
					+ Math.hypot(last[0] - end.x, last[1] - end.y)
					<= Math.hypot(first[0] - end.x, first[1] - end.y)
					+ Math.hypot(last[0] - start.x, last[1] - start.y);
				return (forward ? edgePoints : edgePoints.slice().reverse()).map(([x, y]) => ({ x, y }));
			}
			const p1 = { x: start.x, y: start.y };
			const p2 = { x: end.x, y: end.y };
			if (settings.lineStyle === 'Jagged') {
				const random = new JavaRandom(start.seedToNext || '0');
				const result: Point[] = [p1];
				const meanWidth = this.meanCenterWidth(document);
				const amplitude = meanWidth / 2;
				const minLength = Math.max(2, meanWidth / 8);
				this.subdivideInterior(p1, p2, amplitude, minLength, random, result);
				result.push(p2);
				return result;
			}
			const p0 = segmentIndex === 0
				? { x: p1.x + (p1.x - p2.x), y: p1.y + (p1.y - p2.y) }
				: { x: nodes[segmentIndex - 1].x, y: nodes[segmentIndex - 1].y };
			const p3 = segmentIndex === segmentCount - 1
				? { x: p2.x + (p2.x - p1.x), y: p2.y + (p2.y - p1.y) }
				: { x: nodes[segmentIndex + 2].x, y: nodes[segmentIndex + 2].y };
			const curve = CurveCreatorPort.createCurveSegment(p0, p1, p2, p3, CurveCreatorPort.defaultDistanceBetweenPoints);
			if (!curve.length || distance(curve[curve.length - 1], p2) > 1e-5) curve.push(p2);
			return curve;
		}

		private static meanCenterWidth(document: RendererDocument): number {
			let total = 0;
			let count = 0;
			for (const center of document.centers.values()) {
				for (const neighborId of center.neighbors) {
					if (neighborId <= center.index) continue;
					const neighbor = document.centers.get(neighborId);
					if (!neighbor) continue;
					total += Math.hypot(center.x - neighbor.x, center.y - neighbor.y);
					count += 1;
				}
			}
			return count ? total / count : 42;
		}

		private static subdivideInterior(a: Point, b: Point, width: number, minLength: number, random: JavaRandom, result: Point[]): void {
			const segmentLength = distance(a, b);
			if (segmentLength < minLength) return;
			const maxDisplacement = Math.min(width, segmentLength / 4);
			if (maxDisplacement <= 0) return;
			const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
			const dx = b.x - a.x;
			const dy = b.y - a.y;
			const length = Math.hypot(dx, dy);
			if (!length) return;
			const displacement = (random.nextDouble() * 2 - 1) * maxDisplacement;
			const displaced = { x: mid.x + (-dy / length) * displacement, y: mid.y + (dx / length) * displacement };
			this.subdivideInterior(a, displaced, width * 0.5, minLength, random, result);
			result.push(displaced);
			this.subdivideInterior(displaced, b, width * 0.5, minLength, random, result);
		}

		private static drawSmoothTransition(context: RasterContext, path: Point[], fromWidth: number, currentWidth: number, toWidth: number): void {
			if (path.length < 2) return;
			const widthAtStart = (fromWidth + currentWidth) / 2;
			const widthAtEnd = (toWidth + currentWidth) / 2;
			let previousWidth = widthAtStart;
			let pathSoFar: Point[] = [path[0]];
			let pathLength = 0;
			for (let index = 1; index < path.length; index += 1) pathLength += distance(path[index - 1], path[index]);
			if (!pathLength) return;
			let lengthSoFar = 0;
			for (let index = 1; index < path.length; index += 1) {
				const ratio = lengthSoFar / pathLength;
				const width = ratio < 0.5
					? (1 - ratio * 2) * widthAtStart + ratio * 2 * currentWidth
					: (1 - (ratio - 0.5)) * currentWidth + (ratio - 0.5) * widthAtEnd;
				pathSoFar.push(path[index]);
				if (Math.abs(width - previousWidth) > 1e-6) {
					context.lineWidth = previousWidth;
					StrokePort.drawPolyline(context, pathSoFar);
					pathSoFar = [path[index]];
					previousWidth = width;
				}
				lengthSoFar += distance(path[index - 1], path[index]);
			}
			if (pathSoFar.length > 1) {
				context.lineWidth = widthAtEnd;
				StrokePort.drawPolyline(context, pathSoFar);
			}
		}
	}
}
