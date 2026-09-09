namespace NortantisClient {
	export class CurveCreatorPort {
		static readonly defaultDistanceBetweenPoints = 4.0;

		static createCurveSegment(p0: Point, p1: Point, p2: Point, p3: Point, distanceBetweenPoints: number): Point[] {
			const numPoints = Math.trunc(distance(p1, p2) * (1 / distanceBetweenPoints));
			if (numPoints === 0) return [{ ...p1 }, { ...p2 }];
			const curve: Point[] = [];
			const t0 = 0;
			const t1 = this.calcT(t0, p0, p1);
			const t2 = this.calcT(t1, p1, p2);
			const t3 = this.calcT(t2, p2, p3);
			const step = (t2 - t1) / numPoints;
			for (let t = t1; t < t2; t += step) {
				const a1 = add(multiply(p0, (t1 - t) / (t1 - t0)), multiply(p1, (t - t0) / (t1 - t0)));
				const a2 = add(multiply(p1, (t2 - t) / (t2 - t1)), multiply(p2, (t - t1) / (t2 - t1)));
				const a3 = add(multiply(p2, (t3 - t) / (t3 - t2)), multiply(p3, (t - t2) / (t3 - t2)));
				const b1 = add(multiply(a1, (t2 - t) / (t2 - t0)), multiply(a2, (t - t0) / (t2 - t0)));
				const b2 = add(multiply(a2, (t3 - t) / (t3 - t1)), multiply(a3, (t - t1) / (t3 - t1)));
				const c = add(multiply(b1, (t2 - t) / (t2 - t1)), multiply(b2, (t - t1) / (t2 - t1)));
				if (!Number.isNaN(c.x) && !Number.isNaN(c.y)) curve.push(c);
			}
			return curve;
		}

		static createCurve(path: Point[], distanceBetweenPoints = this.defaultDistanceBetweenPoints): Point[] {
			if (!path || path.length < 2) return [];
			if (path.length === 2) return path.map((value) => ({ ...value }));
			const fakeControlPointWeight = 1;
			const p0 = add(path[0], multiply(subtract(path[0], path[1]), fakeControlPointWeight));
			const last = path[path.length - 1];
			const previous = path[path.length - 2];
			const p3 = add(last, multiply(subtract(last, previous), fakeControlPointWeight));
			const pathToUse = [p0, ...path.map((value) => ({ ...value })), p3];
			const curve: Point[] = [{ ...path[0] }];
			for (let i = 0; i < pathToUse.length - 1; i += 1) {
				const s0 = i === 0 ? pathToUse[0] : pathToUse[i - 1];
				const s1 = pathToUse[i];
				const s2 = pathToUse[i + 1];
				const s3 = i === pathToUse.length - 2 ? pathToUse[i + 1] : pathToUse[i + 2];
				const segment = this.createCurveSegment(s0, s1, s2, s3, distanceBetweenPoints);
				for (let j = 1; j < segment.length; j += 1) curve.push(segment[j]);
			}
			const curveLast = curve[curve.length - 1];
			if (curveLast.x !== last.x || curveLast.y !== last.y) curve.push({ ...last });
			return curve;
		}

		private static calcT(t: number, p0: Point, p1: Point): number {
			const a = Math.pow(p1.x - p0.x, 2) + Math.pow(p1.y - p0.y, 2);
			const b = Math.pow(a, 0.5);
			const alpha = 0.5;
			return Math.pow(b, alpha) + t;
		}
	}
}
