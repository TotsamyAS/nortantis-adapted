namespace NortantisClient {
	export function point(x: number, y: number): Point {
		return { x, y };
	}

	export function tupleToPoint(value: PointTuple): Point {
		return { x: value[0], y: value[1] };
	}

	export function add(a: Point, b: Point): Point {
		return { x: a.x + b.x, y: a.y + b.y };
	}

	export function subtract(a: Point, b: Point): Point {
		return { x: a.x - b.x, y: a.y - b.y };
	}

	export function multiply(a: Point, scalar: number): Point {
		return { x: a.x * scalar, y: a.y * scalar };
	}

	export function distance(a: Point, b: Point): number {
		return Math.hypot(a.x - b.x, a.y - b.y);
	}

	export function distanceSquared(a: Point, b: Point): number {
		const dx = a.x - b.x;
		const dy = a.y - b.y;
		return dx * dx + dy * dy;
	}

	export function clamp(value: number, min: number, max: number): number {
		return Math.max(min, Math.min(max, value));
	}

	export function rectUnion(a: Rect | null, b: Rect | null): Rect | null {
		if (!a) return b ? { ...b } : null;
		if (!b) return { ...a };
		const x0 = Math.min(a.x, b.x);
		const y0 = Math.min(a.y, b.y);
		const x1 = Math.max(a.x + a.width, b.x + b.width);
		const y1 = Math.max(a.y + a.height, b.y + b.height);
		return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
	}

	export function padRect(rect: Rect, padding: number, maxWidth?: number, maxHeight?: number): Rect {
		let x = Math.floor(rect.x - padding);
		let y = Math.floor(rect.y - padding);
		let right = Math.ceil(rect.x + rect.width + padding);
		let bottom = Math.ceil(rect.y + rect.height + padding);
		if (maxWidth != null) {
			x = Math.max(0, x);
			right = Math.min(maxWidth, right);
		}
		if (maxHeight != null) {
			y = Math.max(0, y);
			bottom = Math.min(maxHeight, bottom);
		}
		return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
	}

	export function boundsForPoints(points: PointTuple[]): Rect | null {
		if (!points.length) return null;
		let minX = Number.POSITIVE_INFINITY;
		let minY = Number.POSITIVE_INFINITY;
		let maxX = Number.NEGATIVE_INFINITY;
		let maxY = Number.NEGATIVE_INFINITY;
		for (const [x, y] of points) {
			minX = Math.min(minX, x);
			minY = Math.min(minY, y);
			maxX = Math.max(maxX, x);
			maxY = Math.max(maxY, y);
		}
		return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
	}

	export function flattenPoints(points: PointTuple[] | Point[]): number[] {
		const result: number[] = [];
		for (const item of points as Array<PointTuple | Point>) {
			if (Array.isArray(item)) result.push(item[0], item[1]);
			else result.push(item.x, item.y);
		}
		return result;
	}

	export function pointToSegmentDistance(p: Point, a: Point, b: Point): number {
		const dx = b.x - a.x;
		const dy = b.y - a.y;
		if (dx === 0 && dy === 0) return distance(p, a);
		const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy), 0, 1);
		return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
	}

	export function projectPointToPreview(projectPoint: Point, metadata: Record<string, any> | null, mapWidth: number, mapHeight: number): Point {
		const logicalWidth = Number(metadata?.width || mapWidth || 1);
		const logicalHeight = Number(metadata?.height || mapHeight || 1);
		return {
			x: projectPoint.x * (mapWidth / logicalWidth),
			y: projectPoint.y * (mapHeight / logicalHeight)
		};
	}

	export function projectRadiusToPreview(radius: number, metadata: Record<string, any> | null, mapWidth: number): number {
		const logicalWidth = Number(metadata?.width || mapWidth || 1);
		return radius * (mapWidth / logicalWidth);
	}

	export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
		const rf = r / 255;
		const gf = g / 255;
		const bf = b / 255;
		const max = Math.max(rf, gf, bf);
		const min = Math.min(rf, gf, bf);
		const delta = max - min;
		let h = 0;
		if (delta !== 0) {
			if (max === rf) h = ((gf - bf) / delta) % 6;
			else if (max === gf) h = (bf - rf) / delta + 2;
			else h = (rf - gf) / delta + 4;
			h /= 6;
			if (h < 0) h += 1;
		}
		const s = max === 0 ? 0 : delta / max;
		return [h, s, max];
	}

	export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
		const normalizedH = ((h % 1) + 1) % 1;
		const i = Math.floor(normalizedH * 6);
		const f = normalizedH * 6 - i;
		const p = v * (1 - s);
		const q = v * (1 - f * s);
		const t = v * (1 - (1 - f) * s);
		let r = 0, g = 0, b = 0;
		switch (i % 6) {
			case 0: r = v; g = t; b = p; break;
			case 1: r = q; g = v; b = p; break;
			case 2: r = p; g = v; b = t; break;
			case 3: r = p; g = q; b = v; break;
			case 4: r = t; g = p; b = v; break;
			case 5: r = v; g = p; b = q; break;
		}
		return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
	}
}
