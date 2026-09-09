namespace NortantisClient {
	export class RendererDocument {
		settings: RenderSettings | null = null;
		metadata: Record<string, unknown> | null = null;
		images: RenderImagesModel | null = null;
		centers = new Map<number, CenterModel>();
		edges = new Map<number, EdgeModel>();
		regions = new Map<number, RegionModel>();
		roads: RoadModel[] = [];
		rivers: RiverModel[] = [];
		texts: TextModel[] = [];
		icons: IconModel[] = [];
		revision = 0;
		terrainVersion = 0;
		regionVersion = 0;
		private edgesByCenters = new Map<string, EdgeModel>();
		private customBoundaryEdges = new Set<number>();

		load(model: RenderModel): void {
			this.terrainVersion++;
			this.regionVersion = 0;
			this.settings = model.settings;
			this.metadata = model.metadata;
			this.images = model.images;
			this.centers.clear();
			this.edges.clear();
			this.regions.clear();
			this.customBoundaryEdges.clear();
			for (const center of model.topology.centers) this.centers.set(center.index, center);
			for (const edge of model.topology.edges) this.edges.set(edge.index, edge);
			for (const region of model.regions) this.regions.set(region.id, region);
			this.rebuildEdgeIndex();
			this.roads = model.roads || [];
			this.rivers = model.rivers || [];
			this.texts = model.texts || [];
			this.icons = model.icons || [];
			this.revision = Number((model.metadata as any)?.revision || 0);
		}

		mergeDelta(delta: RenderDelta): Set<number> {
			if (!delta.commandTypes || delta.commandTypes.some(type => /^(terrain|region|river)\./.test(type))) this.terrainVersion++;
			const drawRegionColorsChanged = this.settings != null && delta.settings != null
				&& this.settings.drawRegionColors !== delta.settings.drawRegionColors;
			if (drawRegionColorsChanged || (delta.regions !== undefined && this.regionsDiffer(delta.regions))) this.regionVersion++;
			this.settings = delta.settings || this.settings;
			const changed = new Set<number>();
			for (const center of delta.topology?.centers || []) {
				this.centers.set(center.index, center);
				changed.add(center.index);
			}
			for (const edge of delta.topology?.edges || []) this.edges.set(edge.index, edge);
			this.rebuildEdgeIndex();
			if (delta.regions) {
				this.regions.clear();
				for (const region of delta.regions) this.regions.set(region.id, region);
			}
			if (delta.roads) this.roads = delta.roads;
			if (delta.rivers) this.rivers = delta.rivers;
			if (delta.texts) this.texts = delta.texts;
			if (delta.icons) this.icons = delta.icons;
			this.revision = delta.revision;
			return changed;
		}

		reconcileDelta(delta: RenderDelta, optimisticOperations: RendererOperation[]): Set<number> {
			const changed = this.mergeDelta(delta);
			for (const operation of optimisticOperations) {
				if (this.operationWasOverwrittenByDelta(operation, delta)) {
					for (const id of this.applyLocalOperation(operation)) changed.add(id);
				} else {
					this.restoreOptimisticSetting(operation);
				}
			}
			return changed;
		}

		prepareOperation(operation: RendererOperation): RendererOperation {
			const prepared = structuredClone(operation);
			const type = String(prepared.type || '');
			if (type === 'region.boundary.draw' || type === 'region.boundary.erase') return this.prepareBoundaryOperation(prepared);
			if (type === 'region.paint') return this.prepareRegionPaintOperation(prepared);
			if (type === 'region.islands.lasso') return this.prepareIslandOperation(prepared);
			return prepared;
		}

		toRenderModel(): RenderModel {
			if (!this.settings || !this.images) throw new Error('Render model is unavailable');
			return {
				ok: true,
				metadata: structuredClone(this.metadata || {}),
				settings: structuredClone(this.settings),
				topology: {
					centers: [...this.centers.values()].map(center => structuredClone(center)),
					edges: [...this.edges.values()].map(edge => structuredClone(edge))
				},
				regions: [...this.regions.values()].map(region => structuredClone(region)),
				roads: structuredClone(this.roads),
				rivers: structuredClone(this.rivers),
				texts: structuredClone(this.texts),
				icons: structuredClone(this.icons),
				images: structuredClone(this.images)
			};
		}

		textAtProjectPoint(x: number, y: number): TextModel | null {
			if (!this.texts.length) return null;
			const point = this.graphPoint(x, y);
			const resolution = this.settings?.resolution || 1;
			let best: TextModel | null = null;
			let bestDistance = Number.POSITIVE_INFINITY;
			for (const text of this.texts) {
				const distance = Math.hypot(text.x - point.x, text.y - point.y);
				const style = this.settings?.textStyles?.[text.textType] || this.settings?.textStyles?.Other_mountains;
				const threshold = Math.max(24 * resolution, Number(style?.size || 24) * resolution * Math.max(1.5, Math.min(5, String(text.text || '').length * 0.28)));
				if (distance <= threshold && distance < bestDistance) { best = text; bestDistance = distance; }
			}
			if (!best) return null;
			const result = structuredClone(best);
			const project = this.projectTuple([best.x, best.y]);
			result.x = project[0];
			result.y = project[1];
			return result;
		}

		regionAtProjectPoint(x: number, y: number): { regionId: number; color: string } | null {
			const center = this.closestCenter(x, y, true);
			if (!center || center.regionId == null) return null;
			const color = this.regions.get(center.regionId)?.color || [185, 148, 93, 255];
			const hex = `#${color.slice(0, 3).map(value => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')).join('')}`;
			return { regionId: center.regionId, color: hex };
		}

		editorTopologyPolygons(): BrushPolygon[] {
			if (!this.settings) return [];
			const result: BrushPolygon[] = [];
			for (const center of this.centers.values()) {
				const graphPoints = center.polygon?.length && center.polygon.length >= 3
					? center.polygon
					: this.outerPointsForCenter(center);
				if (graphPoints.length < 3) continue;
				result.push({
					index: center.index,
					center: this.projectTuple([center.x, center.y]),
					points: graphPoints.map(point => this.projectTuple(point)),
					isWater: center.isWater,
					isLake: center.isLake,
					regionId: center.regionId
				});
			}
			return result;
		}

		applyLocalOperation(operation: RendererOperation): Set<number> {
			const changed = new Set<number>();
			const type = String(operation.type || '');
			if (type === 'terrain.stroke' || type === 'terrain.brush') {
				this.terrainVersion++;
				const ids = Array.isArray(operation.clientCenterIds) && operation.clientCenterIds.length > 0
					? operation.clientCenterIds.map((id: unknown) => Number(id)).filter(Number.isInteger)
					: this.findCentersForStroke(operation);
				const water = operation.mode === 'water';
				for (const id of ids) {
					const center = this.centers.get(id);
					if (!center) continue;
					center.isWater = water;
					center.isLake = false;
					if (water) center.regionId = null;
					else if (center.regionId == null) {
						center.regionId = center.neighbors.map(id => this.centers.get(id)?.regionId).find(id => id != null) ?? this.regions.keys().next().value ?? null;
					}
					this.addCenterAndNeighbors(changed, id);
				}
				this.refreshEdgeFlags(changed);
				return changed;
			}
			if (type === 'region.boundary.draw' || type === 'region.boundary.erase') {
				this.terrainVersion++;
				if (this.settings) this.settings.drawRegionBoundaries = true;
				const prepared = Array.isArray(operation.clientBoundaryEdgeIds) ? operation : this.prepareBoundaryOperation(operation);
				const ids = this.numberArray(prepared.clientBoundaryEdgeIds);
				const drawing = type === 'region.boundary.draw';
				const mergePairs: [number, number][] = [];
				if (drawing) {
					const sourceRegionId = Number(prepared.clientSourceRegionId);
					const createdRegionId = Number(prepared.clientCreatedRegionId);
					const splitIds = this.numberArray(prepared.clientSplitCenterIds);
					if (Number.isInteger(sourceRegionId) && Number.isInteger(createdRegionId) && splitIds.length) {
						const sourceColor = this.regions.get(sourceRegionId)?.color || [185, 148, 93, 255];
						this.regions.set(createdRegionId, { id: createdRegionId, color: [...sourceColor] as Rgba });
						for (const centerId of splitIds) {
							const center = this.centers.get(centerId);
							if (!center || center.isWater || center.regionId !== sourceRegionId) continue;
							center.regionId = createdRegionId;
							this.addCenterAndNeighbors(changed, centerId);
						}
						this.regionVersion++;
					}
				}
				for (const id of ids) {
					const edge = this.edges.get(id);
					if (!edge) continue;
					if (drawing) this.customBoundaryEdges.add(id);
					else this.customBoundaryEdges.delete(id);
					if (!drawing && edge.d0 != null && edge.d1 != null) {
						const left = this.centers.get(edge.d0)?.regionId;
						const right = this.centers.get(edge.d1)?.regionId;
						if (left != null && right != null && left !== right) mergePairs.push([left, right]);
					}
					if (edge.d0 != null) this.addCenterAndNeighbors(changed, edge.d0);
					if (edge.d1 != null) this.addCenterAndNeighbors(changed, edge.d1);
				}
				if (!drawing) {
					for (const [left, right] of mergePairs) this.mergeLocalRegions(left, right, changed);
				}
				this.refreshEdgeFlags(changed);
				return changed;
			}
			if (type === 'region.paint') {
				const prepared = Array.isArray(operation.clientCenterIds) ? operation : this.prepareRegionPaintOperation(operation);
				const ids = this.numberArray(prepared.clientCenterIds);
				const targetRegionId = Number(prepared.clientTargetRegionId);
				const color = typeof prepared.color === 'string' ? this.parseHex(prepared.color) : null;
				if (ids.length && Number.isInteger(targetRegionId) && color) {
					const enablingRegionColors = Boolean(this.settings && !this.settings.drawRegionColors);
					const previous = this.regions.get(targetRegionId)?.color;
					let visualChanged = enablingRegionColors || !previous || previous.some((value, index) => value !== color[index]);
					for (const id of ids) {
						const center = this.centers.get(id);
						if (!center || center.isWater) continue;
						if (center.regionId !== targetRegionId) visualChanged = true;
						center.regionId = targetRegionId;
						this.addCenterAndNeighbors(changed, id);
					}
					this.regions.set(targetRegionId, { id: targetRegionId, color });
					if (this.settings) this.settings.drawRegionColors = true;
					if (visualChanged) { this.regionVersion++; this.terrainVersion++; this.refreshEdgeFlags(changed); }
				}
				return changed;
			}
			if (type === 'region.islands.lasso') {
				this.terrainVersion++;
				const prepared = Array.isArray(operation.clientCenterIds) ? operation : this.prepareIslandOperation(operation);
				const ids = this.numberArray(prepared.clientCenterIds);
				const targetRegionId = Number(prepared.clientTargetRegionId);
				const color = typeof prepared.color === 'string' ? this.parseHex(prepared.color) : null;
				if (ids.length && Number.isInteger(targetRegionId) && color) {
					for (const id of ids) {
						const center = this.centers.get(id);
						if (!center || center.isWater) continue;
						center.regionId = targetRegionId;
						this.addCenterAndNeighbors(changed, id);
					}
					this.regions.set(targetRegionId, { id: targetRegionId, color });
					if (this.settings) this.settings.drawRegionColors = true;
					this.regionVersion++;
					this.refreshEdgeFlags(changed);
				}
				return changed;
			}
			if (type === 'text.add' && this.settings) {
				const location = this.graphPoint(Number(operation.x), Number(operation.y));
				this.settings.drawText = true;
				this.texts.push({ index: this.texts.length, text: String(operation.text || '').trim(), textType: operation.textType || 'Other_mountains', ...location,
					angle: 0, curvature: 0, spacing: 0, backgroundFade: 0, colorOverride: null, boldBackgroundColorOverride: null });
			}
			if (type === 'text.update') {
				const text = this.texts.find(text => text.index === Number(operation.index));
				if (text) {
					text.text = String(operation.text ?? text.text).trim();
					text.textType = operation.textType ?? text.textType;
					if (Number.isFinite(operation.x) && Number.isFinite(operation.y)) Object.assign(text, this.graphPoint(operation.x, operation.y));
				}
			}
			if (type === 'text.delete') {
				this.texts = this.texts.filter(text => text.index !== Number(operation.index)).map((text, index) => ({ ...text, index }));
			}
			if ((type === 'road.add' || type === 'road.draw') && this.settings) {
				const points = this.operationPoints(operation).map(p => this.graphPoint(p.x, p.y));
				if (points.length > 1) { this.roads.push({ points: points.map(p => [p.x, p.y]) }); this.settings.drawRoads = true; }
			}
			if (type === 'road.erase') {
				const line = this.operationPoints(operation).map(p => this.graphPoint(p.x, p.y));
				const radius = Number(operation.radius || 0) * (this.settings?.resolution || 1);
				this.roads = this.roads.filter(road => !this.polylinesClose(road.points, line.map(p => [p.x, p.y]), radius));
			}
			if (type === 'river.draw' && this.settings) {
				const points = this.operationPoints(operation).map(p => this.graphPoint(p.x, p.y));
				if (points.length > 1) {
					const desiredWidth = Math.max(1, Number(operation.width || 2));
					const widthLevel = Math.max(2, Math.round(2 * Math.pow(desiredWidth / Math.max(0.0001, this.settings.resolution), 2)));
					const operationSeed = Math.max(1, Math.trunc(Number(operation.clientOperationId || this.rivers.length + 1)));
					this.rivers.push({ nodes: points.map((point, index) => ({
						x: point.x, y: point.y, widthLevelToNext: index < points.length - 1 ? widthLevel : 0,
						seedToNext: String(operationSeed * 104729 + index * 8191), edgeIndexToNext: -1
					})) });
				}
			}
			if (type === 'river.erase') {
				const line = this.operationPoints(operation).map(p => this.graphPoint(p.x, p.y));
				const radius = Math.max(2, Number(operation.radius || 0) * (this.settings?.resolution || 1));
				this.rivers = this.rivers.filter(river => !this.polylinesClose(
					river.nodes.map(node => [node.x, node.y] as PointTuple), line.map(p => [p.x, p.y]), radius));
			}
			if (type === 'icon.center.set') {
				const imageBase64 = String(operation.clientImageBase64 || '');
				if (!imageBase64) return changed;
				const center = this.closestCenter(Number(operation.x), Number(operation.y), true);
				if (!center) return changed;
				this.icons = this.icons.filter(icon => Math.hypot(icon.centerX - center.x, icon.centerY - center.y) > 4);
				const size = Math.max(18, Number(operation.clientIconSize || 42) * (this.settings?.resolution || 1));
				this.icons.push({ type: String(operation.iconKind || 'mountains'), x: center.x - size / 2, y: center.y - size / 2, centerX: center.x, centerY: center.y, width: size, height: size, imageBase64, contentMaskBase64: '', shadingMaskBase64: '' });
				this.addCenterAndNeighbors(changed, center.index);
			}
			if (type === 'trees.center.set' || type === 'trees.stroke') {
				const imageBase64 = String(operation.clientImageBase64 || '');
				if (!imageBase64) return changed;
				const ids = Array.isArray(operation.clientCenterIds) ? this.numberArray(operation.clientCenterIds) : this.findCentersForStroke(operation);
				const density = Math.max(0.1, Math.min(1, Number(operation.density ?? 0.5)));
				for (const id of ids) {
					const center = this.centers.get(id);
					if (!center || center.isWater) continue;
					this.icons = this.icons.filter(icon => !(icon.type === 'trees' && Math.hypot(icon.centerX - center.x, icon.centerY - center.y) < 8));
					const size = Math.max(10, (12 + density * 16) * (this.settings?.resolution || 1));
					this.icons.push({ type: 'trees', x: center.x - size / 2, y: center.y - size / 2, centerX: center.x, centerY: center.y, width: size, height: size, imageBase64, contentMaskBase64: '', shadingMaskBase64: '' });
					this.addCenterAndNeighbors(changed, id);
				}
			}
			if (type === 'relief.erase' || type === 'relief.erase.stroke' || type === 'icon.center.clear' || type === 'trees.center.clear') {
				const points = this.operationPoints(operation).map(p => this.graphPoint(p.x, p.y));
				const radius = Math.max(6, Number(operation.radius || 18) * (this.settings?.resolution || 1));
				const onlyTrees = type === 'trees.center.clear';
				this.icons = this.icons.filter(icon => {
					if (onlyTrees && icon.type !== 'trees') return true;
					return !points.some(point => Math.hypot(icon.centerX - point.x, icon.centerY - point.y) <= radius + Math.max(icon.width, icon.height) * 0.3);
				});
			}
			return changed;
		}

		boundsForCenters(ids: Iterable<number>): Rect | null {
			let result: Rect | null = null;
			for (const id of ids) {
				const center = this.centers.get(id);
				if (!center) continue;
				const polygon = center.polygon?.length ? center.polygon : center.pieces.flatMap(piece => piece.points);
				if (polygon.length) result = rectUnion(result, boundsForPoints(polygon));
			}
			return result;
		}

		private prepareRegionPaintOperation(operation: RendererOperation): RendererOperation {
			const target = this.closestCenter(Number(operation.x), Number(operation.y), true);
			if (!target || target.regionId == null) return operation;
			const sourceRegionId = target.regionId;
			const sameRegion = [...this.centers.values()].filter(center => !center.isWater && center.regionId === sourceRegionId);
			const component = this.collectRegionComponent(target.index, sourceRegionId);
			const partial = component.size > 0 && component.size < sameRegion.length;
			const targetRegionId = partial ? this.nextRegionId() : sourceRegionId;
			return {
				...operation,
				clientSourceRegionId: sourceRegionId,
				clientTargetRegionId: targetRegionId,
				clientCenterIds: [...(partial ? component : new Set(sameRegion.map(center => center.index)))].sort((a, b) => a - b)
			};
		}

		private prepareIslandOperation(operation: RendererOperation): RendererOperation {
			const polygon = this.operationPoints(operation).map(point => this.graphPoint(point.x, point.y));
			if (polygon.length < 3) return operation;
			const selected = [...this.centers.values()]
				.filter(center => !center.isWater && this.pointInsidePolygon({ x: center.x, y: center.y }, polygon))
				.map(center => center.index);
			if (!selected.length) return operation;
			return { ...operation, clientTargetRegionId: this.nextRegionId(), clientCenterIds: selected.sort((a, b) => a - b) };
		}

		private prepareBoundaryOperation(operation: RendererOperation): RendererOperation {
			const type = String(operation.type || '');
			const line = this.operationPoints(operation).map(point => this.graphPoint(point.x, point.y));
			if (line.length < 2) return operation;
			const radius = Math.max(3, Number(operation.radius || 0) * (this.settings?.resolution || 1));
			if (type === 'region.boundary.erase') {
				const ids = [...this.edges.values()]
					.filter(edge => edge.regionBoundary && this.edgeDistanceToLine(edge, line) <= radius)
					.map(edge => edge.index);
				return { ...operation, clientBoundaryEdgeIds: ids };
			}
			const source = this.closestCenterGraph(line[0], true);
			const sourceRegionId = source?.regionId;
			if (sourceRegionId == null) return operation;
			const allowed = [...this.edges.values()].filter(edge => {
				if (edge.d0 == null || edge.d1 == null) return false;
				const left = this.centers.get(edge.d0);
				const right = this.centers.get(edge.d1);
				return Boolean(left && right && !left.isWater && !right.isWater && left.regionId === sourceRegionId && right.regionId === sourceRegionId);
			});
			if (!allowed.length) return operation;
			const cornerPoints = new Map<string, Point>();
			const adjacency = new Map<string, EdgeModel[]>();
			const endpoint = (edge: EdgeModel, first: boolean): { key: string; point: Point } | null => {
				const id = first ? edge.v0 : edge.v1;
				const explicit = first ? edge.v0Point : edge.v1Point;
				const tuple = explicit || (edge.points.length ? edge.points[first ? 0 : edge.points.length - 1] : null);
				if (!tuple) return null;
				const key = id != null ? `c:${id}` : `p:${Math.round(tuple[0] * 1000)}:${Math.round(tuple[1] * 1000)}`;
				return { key, point: { x: tuple[0], y: tuple[1] } };
			};
			for (const edge of allowed) {
				const a = endpoint(edge, true); const b = endpoint(edge, false);
				if (!a || !b || a.key === b.key) continue;
				cornerPoints.set(a.key, a.point); cornerPoints.set(b.key, b.point);
				(adjacency.get(a.key) || adjacency.set(a.key, []).get(a.key)!).push(edge);
				(adjacency.get(b.key) || adjacency.set(b.key, []).get(b.key)!).push(edge);
			}
			if (cornerPoints.size < 2) return operation;
			const nearestKey = (point: Point, excluded?: string): string | null => {
				let best: string | null = null; let distance = Number.POSITIVE_INFINITY;
				for (const [key, candidate] of cornerPoints) {
					if (key === excluded) continue;
					const next = (candidate.x - point.x) ** 2 + (candidate.y - point.y) ** 2;
					if (next < distance) { distance = next; best = key; }
				}
				return best;
			};
			const average = this.averageNeighborDistance();
			const closed = line.length >= 4 && this.distance(line[0], line[line.length - 1]) <= Math.max(radius * 1.5, average * 1.35);
			const waypoints: string[] = [];
			const start = nearestKey(line[0]);
			if (!start) return operation;
			waypoints.push(start);
			let accumulated = 0; let previous = line[0];
			const spacing = Math.max(8, average * 0.65);
			for (let index = 1; index < line.length - 1; index++) {
				accumulated += this.distance(previous, line[index]); previous = line[index];
				if (accumulated < spacing) continue;
				const key = nearestKey(line[index], waypoints[waypoints.length - 1]);
				if (key) { waypoints.push(key); accumulated = 0; }
			}
			const end = closed ? start : nearestKey(line[line.length - 1], waypoints[waypoints.length - 1]);
			if (end && (closed || end !== waypoints[waypoints.length - 1])) waypoints.push(end);
			if (waypoints.length < 2) return operation;
			const orderedEdges: EdgeModel[] = [];
			for (let index = 0; index < waypoints.length - 1; index++) {
				const segment = this.shortestBoundaryPath(waypoints[index], waypoints[index + 1], adjacency, cornerPoints, line, Math.max(8, radius));
				if (!segment.length) return operation;
				for (const edge of segment) if (orderedEdges.at(-1)?.index !== edge.index) orderedEdges.push(edge);
			}
			if (!orderedEdges.length) return operation;
			const blocked = new Set(orderedEdges.map(edge => edge.index));
			let splitCenters: Set<number> | null = null;
			for (const edge of orderedEdges) {
				if (edge.d0 == null || edge.d1 == null) continue;
				const leftCenter = this.centers.get(edge.d0);
				const rightCenter = this.centers.get(edge.d1);
				if (!leftCenter || !rightCenter || leftCenter.regionId !== sourceRegionId || rightCenter.regionId !== sourceRegionId) continue;
				const left = this.collectRegionComponentWithBlockedEdges(edge.d0, sourceRegionId, blocked);
				const right = this.collectRegionComponentWithBlockedEdges(edge.d1, sourceRegionId, blocked);
				if (!left.size || !right.size || this.sameNumberSet(left, right)) continue;
				splitCenters = left.size <= right.size ? left : right;
				break;
			}
			// A boundary which does not actually divide the source region is rejected on
			// the client. Do not defer this to Java during persistence.
			if (!splitCenters?.size) return operation;
			const createdRegionId = this.nextRegionId();
			const snappedPoints: PointTuple[] = waypoints.map(key => {
				const point = cornerPoints.get(key)!;
				return this.projectTuple([point.x, point.y]);
			});
			return {
				...operation,
				clientSourceRegionId: sourceRegionId,
				clientCreatedRegionId: createdRegionId,
				clientSplitCenterIds: [...splitCenters].sort((a, b) => a - b),
				clientBoundaryEdgeIds: orderedEdges.map(edge => edge.index),
				clientBoundaryPoints: snappedPoints
			};
		}

		private shortestBoundaryPath(start: string, end: string, adjacency: Map<string, EdgeModel[]>, corners: Map<string, Point>, targetLine: Point[], attractionScale: number): EdgeModel[] {
			if (start === end) return [];
			const distances = new Map<string, number>([[start, 0]]);
			const previous = new Map<string, { key: string; edge: EdgeModel }>();
			const queue: { key: string; distance: number }[] = [];
			const push = (entry: { key: string; distance: number }): void => {
				queue.push(entry);
				let index = queue.length - 1;
				while (index > 0) {
					const parent = (index - 1) >> 1;
					if (queue[parent].distance <= entry.distance) break;
					queue[index] = queue[parent];
					index = parent;
				}
				queue[index] = entry;
			};
			const pop = (): { key: string; distance: number } | null => {
				if (!queue.length) return null;
				const result = queue[0];
				const tail = queue.pop()!;
				if (queue.length) {
					let index = 0;
					while (true) {
						const left = index * 2 + 1;
						if (left >= queue.length) break;
						const right = left + 1;
						const child = right < queue.length && queue[right].distance < queue[left].distance ? right : left;
						if (queue[child].distance >= tail.distance) break;
						queue[index] = queue[child];
						index = child;
					}
					queue[index] = tail;
				}
				return result;
			};
			push({ key: start, distance: 0 });
			const otherKey = (edge: EdgeModel, key: string): string | null => {
				const keys = this.edgeCornerKeys(edge);
				if (!keys) return null;
				return keys[0] === key ? keys[1] : keys[1] === key ? keys[0] : null;
			};
			while (queue.length) {
				const node = pop()!;
				if (node.distance !== distances.get(node.key)) continue;
				if (node.key === end) break;
				for (const edge of adjacency.get(node.key) || []) {
					const next = otherKey(edge, node.key);
					if (!next) continue;
					const a = corners.get(node.key); const b = corners.get(next);
					if (!a || !b) continue;
					const midpoint = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
					const lineDistance = this.pointDistanceToPolyline(midpoint, targetLine) / attractionScale;
					const weight = this.distance(a, b) * (1 + lineDistance * lineDistance * 10);
					const candidate = node.distance + weight;
					if (candidate < (distances.get(next) ?? Number.POSITIVE_INFINITY)) {
						distances.set(next, candidate);
						previous.set(next, { key: node.key, edge });
						push({ key: next, distance: candidate });
					}
				}
			}
			if (!previous.has(end)) return [];
			const reversed: EdgeModel[] = [];
			let current = end;
			while (current !== start) {
				const step = previous.get(current);
				if (!step) return [];
				reversed.push(step.edge); current = step.key;
			}
			return reversed.reverse();
		}

		private edgeCornerKeys(edge: EdgeModel): [string, string] | null {
			const tupleA = edge.v0Point || edge.points[0];
			const tupleB = edge.v1Point || edge.points[edge.points.length - 1];
			if (!tupleA || !tupleB) return null;
			const key = (id: number | null | undefined, point: PointTuple) => id != null ? `c:${id}` : `p:${Math.round(point[0] * 1000)}:${Math.round(point[1] * 1000)}`;
			return [key(edge.v0, tupleA), key(edge.v1, tupleB)];
		}

		private collectRegionComponent(startId: number, regionId: number): Set<number> {
			return this.collectRegionComponentWithBlockedEdges(startId, regionId, new Set());
		}

		private collectRegionComponentWithBlockedEdges(startId: number, regionId: number, blockedEdges: Set<number>): Set<number> {
			const result = new Set<number>();
			const queue = [startId];
			let cursor = 0;
			while (cursor < queue.length) {
				const id = queue[cursor++];
				if (result.has(id)) continue;
				const center = this.centers.get(id);
				if (!center || center.isWater || center.regionId !== regionId) continue;
				result.add(id);
				for (const neighbor of center.neighbors) {
					const edge = this.edgesByCenters.get(this.centerPairKey(id, neighbor));
					if (edge && (blockedEdges.has(edge.index) || edge.regionBoundary || this.customBoundaryEdges.has(edge.index))) continue;
					queue.push(neighbor);
				}
			}
			return result;
		}

		private sameNumberSet(first: Set<number>, second: Set<number>): boolean {
			if (first.size !== second.size) return false;
			for (const value of first) if (!second.has(value)) return false;
			return true;
		}

		private mergeLocalRegions(first: number, second: number, changed: Set<number>): void {
			if (first === second) return;
			const retained = Math.min(first, second); const removed = Math.max(first, second);
			for (const center of this.centers.values()) {
				if (center.regionId !== removed) continue;
				center.regionId = retained;
				this.addCenterAndNeighbors(changed, center.index);
			}
			this.regions.delete(removed);
			this.regionVersion++;
		}

		private nextRegionId(): number {
			let largest = -1;
			for (const id of this.regions.keys()) largest = Math.max(largest, id);
			for (const center of this.centers.values()) if (center.regionId != null) largest = Math.max(largest, center.regionId);
			return largest + 1;
		}

		private regionsDiffer(next: RegionModel[]): boolean {
			if (next.length !== this.regions.size) return true;
			for (const region of next) {
				const current = this.regions.get(region.id);
				if (!current || current.color.some((value, index) => value !== region.color[index])) return true;
			}
			return false;
		}

		private operationWasOverwrittenByDelta(operation: RendererOperation, delta: RenderDelta): boolean {
			const type = String(operation.type || '');
			if (type === 'terrain.stroke' || type === 'terrain.brush' || type.startsWith('region.boundary.')) return Boolean(delta.topology?.centers?.length || delta.topology?.edges?.length);
			if (type === 'region.paint' || type === 'region.islands.lasso') return delta.regions !== undefined || Boolean(delta.topology?.centers?.length);
			if (type === 'road.add' || type === 'road.draw' || type === 'road.erase') return delta.roads !== undefined;
			if (type === 'river.draw' || type === 'river.erase') return delta.rivers !== undefined;
			if (type === 'text.add' || type === 'text.update' || type === 'text.delete') return delta.texts !== undefined;
			if (/^(icon|trees|relief)\./.test(type)) return delta.icons !== undefined;
			return false;
		}

		private restoreOptimisticSetting(operation: RendererOperation): void {
			if (!this.settings) return;
			const type = String(operation.type || '');
			if (type === 'region.paint' || type === 'region.islands.lasso') this.settings.drawRegionColors = true;
			else if (type.startsWith('region.boundary.')) this.settings.drawRegionBoundaries = true;
			else if (type === 'road.add' || type === 'road.draw') this.settings.drawRoads = true;
			else if (type === 'text.add') this.settings.drawText = true;
		}

		private findCentersForStroke(operation: RendererOperation): number[] {
			const points = this.operationPoints(operation);
			const radius = Number(operation.radius || 0);
			const resolution = this.settings?.resolution || 1;
			const selected = new Set<number>();
			for (const sample of points) {
				let sampleSelected = false;
				const graphPoint = this.graphPoint(sample.x, sample.y);
				const radiusPixels = radius * resolution;
				let closest: CenterModel | null = null;
				let closestDistance = Number.POSITIVE_INFINITY;
				for (const center of this.centers.values()) {
					const d = Math.hypot(center.x - graphPoint.x, center.y - graphPoint.y);
					if (d < closestDistance) { closestDistance = d; closest = center; }
					if (d <= radiusPixels || center.pieces.some((piece) => piece.points.some(([x, y]) => Math.hypot(x - graphPoint.x, y - graphPoint.y) <= radiusPixels))) {
						selected.add(center.index); sampleSelected = true;
					}
				}
				if (!sampleSelected && closest) selected.add(closest.index);
			}
			return [...selected];
		}

		private operationPoints(operation: RendererOperation): Point[] {
			return (Array.isArray(operation.points) ? operation.points : [[operation.x, operation.y]])
				.map((p: any) => ({ x: Number(Array.isArray(p) ? p[0] : p.x), y: Number(Array.isArray(p) ? p[1] : p.y) }))
				.filter((p: Point) => Number.isFinite(p.x) && Number.isFinite(p.y));
		}

		private graphPoint(x: number, y: number): Point {
			const resolution = this.settings?.resolution || 1;
			const padding = this.settings?.borderPadding || 0;
			return { x: x * resolution - padding, y: y * resolution - padding };
		}

		private projectTuple(point: PointTuple): PointTuple {
			const resolution = this.settings?.resolution || 1;
			const padding = this.settings?.borderPadding || 0;
			return [(point[0] + padding) / resolution, (point[1] + padding) / resolution];
		}

		private closestCenter(projectX: number, projectY: number, editableOnly = false): CenterModel | null {
			return this.closestCenterGraph(this.graphPoint(projectX, projectY), editableOnly);
		}

		private closestCenterGraph(point: Point, editableOnly = false): CenterModel | null {
			let best: CenterModel | null = null;
			let bestDistance = Number.POSITIVE_INFINITY;
			for (const center of this.centers.values()) {
				if (editableOnly && (center.isWater || center.regionId == null)) continue;
				const d = (center.x - point.x) ** 2 + (center.y - point.y) ** 2;
				if (d < bestDistance) { bestDistance = d; best = center; }
			}
			return best;
		}

		private refreshEdgeFlags(changed: Set<number>): void {
			for (const edge of this.edges.values()) {
				if ((edge.d0 != null && changed.has(edge.d0)) || (edge.d1 != null && changed.has(edge.d1))) {
					const d0 = edge.d0 == null ? null : this.centers.get(edge.d0);
					const d1 = edge.d1 == null ? null : this.centers.get(edge.d1);
					if (d0 && d1) {
						edge.coast = d0.isWater !== d1.isWater && !((d0.isWater && d0.isLake) || (d1.isWater && d1.isLake));
						edge.lakeShore = d0.isWater !== d1.isWater && !edge.coast;
						edge.regionBoundary = this.customBoundaryEdges.has(edge.index) || (d0.regionId != null && d1.regionId != null && d0.regionId !== d1.regionId);
					}
				}
			}
		}

		private rebuildEdgeIndex(): void {
			this.edgesByCenters.clear();
			for (const edge of this.edges.values()) {
				if (edge.d0 != null && edge.d1 != null) this.edgesByCenters.set(this.centerPairKey(edge.d0, edge.d1), edge);
			}
		}

		private centerPairKey(first: number, second: number): string {
			return first < second ? `${first}:${second}` : `${second}:${first}`;
		}

		private addCenterAndNeighbors(changed: Set<number>, id: number): void {
			changed.add(id);
			for (const neighbor of this.centers.get(id)?.neighbors || []) changed.add(neighbor);
		}

		private outerPointsForCenter(center: CenterModel): PointTuple[] {
			const unique = new Map<string, PointTuple>();
			for (const piece of center.pieces || []) {
				for (let index = 1; index < piece.points.length; index++) {
					const point = piece.points[index];
					unique.set(`${Math.round(point[0] * 1000)}:${Math.round(point[1] * 1000)}`, point);
				}
			}
			return [...unique.values()].sort((a, b) => Math.atan2(a[1] - center.y, a[0] - center.x) - Math.atan2(b[1] - center.y, b[0] - center.x));
		}

		private numberArray(value: unknown): number[] {
			return Array.isArray(value) ? value.map(Number).filter(Number.isInteger) : [];
		}

		private averageNeighborDistance(): number {
			let total = 0; let count = 0;
			for (const center of this.centers.values()) {
				for (const neighborId of center.neighbors) {
					if (neighborId <= center.index) continue;
					const neighbor = this.centers.get(neighborId);
					if (!neighbor) continue;
					total += Math.hypot(center.x - neighbor.x, center.y - neighbor.y); count++;
					if (count >= 600) return total / count;
				}
			}
			return count ? total / count : 42;
		}

		private edgeDistanceToLine(edge: EdgeModel, line: Point[]): number {
			let best = Number.POSITIVE_INFINITY;
			const edgePoints = edge.points.map(([x, y]) => ({ x, y }));
			for (const point of edgePoints) best = Math.min(best, this.pointDistanceToPolyline(point, line));
			for (const point of line) best = Math.min(best, this.pointDistanceToPolyline(point, edgePoints));
			return best;
		}

		private pointDistanceToPolyline(point: Point, line: Point[]): number {
			if (!line.length) return Number.POSITIVE_INFINITY;
			if (line.length === 1) return this.distance(point, line[0]);
			let best = Number.POSITIVE_INFINITY;
			for (let index = 0; index < line.length - 1; index++) best = Math.min(best, this.pointSegmentDistance(point, line[index], line[index + 1]));
			return best;
		}

		private pointSegmentDistance(point: Point, start: Point, end: Point): number {
			const dx = end.x - start.x; const dy = end.y - start.y;
			if (!dx && !dy) return this.distance(point, start);
			const t = clamp(((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy), 0, 1);
			return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
		}

		private polylinesClose(first: PointTuple[], second: PointTuple[], radius: number): boolean {
			const a = first.map(([x, y]) => ({ x, y })); const b = second.map(([x, y]) => ({ x, y }));
			return a.some(point => this.pointDistanceToPolyline(point, b) <= radius) || b.some(point => this.pointDistanceToPolyline(point, a) <= radius);
		}

		private pointInsidePolygon(point: Point, polygon: Point[]): boolean {
			let inside = false;
			for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
				const a = polygon[i]; const b = polygon[j];
				if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / ((b.y - a.y) || Number.EPSILON) + a.x) inside = !inside;
			}
			return inside;
		}

		private distance(first: Point, second: Point): number { return Math.hypot(first.x - second.x, first.y - second.y); }

		private parseHex(value: string): Rgba | null {
			if (!/^#[0-9a-fA-F]{6}$/.test(value)) return null;
			return [parseInt(value.slice(1, 3), 16), parseInt(value.slice(3, 5), 16), parseInt(value.slice(5, 7), 16), 255];
		}
	}
}
