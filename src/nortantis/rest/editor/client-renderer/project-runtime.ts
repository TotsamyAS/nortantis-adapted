namespace NortantisClient {
	type JsonRecord = Record<string, any>;
	type Site = { x: number; y: number };
	interface GenerationAssetResource { type: string; group: string; name: string; imageBase64: string; }
	interface GenerationNamePack { locale: 'ru' | 'en'; placeNames: string[]; personNames: string[]; regionNames: string[]; regionDisallowedSuffixes: string[]; }
	interface GenerationResources { ok: boolean; artPack: string; icons: Record<string, GenerationAssetResource[]>; names: GenerationNamePack; durationMs?: number; }
	type WorkingCorner = { id: number; x: number; y: number; border: boolean; touches: Set<number> };

	const CLIENT_PROJECT_KEY = '__dungeonOverlordClient';
	const CLIENT_PROJECT_VERSION = 1;
	const CLIENT_GENERATION_VERSION = 13;
	const DEFAULT_REGION_COLOR: Rgba = [201, 174, 119, 255];
	const DEFAULT_LAND: Rgba = [214, 192, 146, 255];
	const DEFAULT_OCEAN: Rgba = [132, 155, 153, 255];
	const DEFAULT_DARK: Rgba = [72, 58, 42, 220];
	const UTF8 = new TextEncoder();
	const UTF8_DECODER = new TextDecoder();

	export interface ClientProjectOpenResult {
		raw: JsonRecord;
		model: RenderModel;
		projectBase64: string;
	}

	export class ProjectRuntime {
		static async open(projectBase64: string, projectName = ''): Promise<ClientProjectOpenResult> {
			const text = decodeBase64Utf8(projectBase64);
			const raw = parseProjectJson(text);
			const extension = raw?.[CLIENT_PROJECT_KEY];
			const locale = normalizeNameLocale(raw.nameLocale);
			const embeddedSeed = extractLong(text, 'randomSeed') || stringLong(raw.randomSeed, '1');
			let embedded = extension?.renderModel;
			if (!embedded && typeof extension?.renderModelGzipBase64 === 'string') {
				try { embedded = JSON.parse(await gunzipBase64Utf8(extension.renderModelGzipBase64)); } catch { embedded = null; }
			}
			if (embedded && embedded.ok && embedded.topology?.centers?.length) {
				const model = structuredClone(embedded) as RenderModel;
				model.metadata = { ...(model.metadata || {}), projectName, clientNative: true };
				if (!raw.__clientBlank && needsGeneratedFeatureUpgrade(model, locale)) {
					const resources = await fetchGenerationResources(locale, raw.books);
					if (generationResourcesUsable(resources, locale)) upgradeLegacyGeneratedFeatures(model, embeddedSeed, resources!);
				}
				return { raw, model, projectBase64 };
			}
			const resources = raw.__clientBlank ? null : await fetchGenerationResources(locale, raw.books);
			const model = buildRenderModel(raw, projectName, text, resources);
			return { raw, model, projectBase64 };
		}

		static async create(size = 2048, blank = false, projectName = '', options: { regionCount?: number | null; locale?: string | null } = {}): Promise<ClientProjectOpenResult> {
			const normalizedSize = size <= 1024 ? 1024 : size >= 4096 ? 4096 : 2048;
			const seed = randomSignedLong();
			const raw = defaultProjectSettings(normalizedSize, blank, seed);
			raw.nameLocale = normalizeNameLocale(options.locale || raw.nameLocale);
			if (Number.isFinite(Number(options.regionCount)) && Number(options.regionCount) >= 2) raw.regionCount = Math.round(Number(options.regionCount));
			const resources = blank ? null : await fetchGenerationResources(raw.nameLocale, raw.books);
			if (!blank && !generationResourcesUsable(resources, raw.nameLocale)) throw new Error('generationResourcesUnavailable');
			const text = JSON.stringify(raw);
			const model = buildRenderModel(raw, projectName, text, resources);
			raw[CLIENT_PROJECT_KEY] = { version: CLIENT_PROJECT_VERSION };
			const projectBase64 = encodeBase64Utf8(JSON.stringify(raw));
			return { raw, model, projectBase64 };
		}

		static async serialize(rawProject: JsonRecord | null, model: RenderModel): Promise<string> {
			const raw = rawProject && typeof rawProject === 'object' ? structuredClone(rawProject) : {};
			const snapshot = structuredClone(model);
			snapshot.ok = true;
			raw.version = raw.version || '3.2';
			raw.generatedWidth = snapshot.settings.interiorWidth;
			raw.generatedHeight = snapshot.settings.interiorHeight;
			raw.resolution = snapshot.settings.resolution || 1;
			raw.drawRegionColors = snapshot.settings.drawRegionColors;
			raw.drawRegionBoundaries = snapshot.settings.drawRegionBoundaries;
			raw.drawRoads = snapshot.settings.drawRoads;
			raw.drawText = snapshot.settings.drawText;
			raw.edits = serializeCompatibilityEdits(raw.edits, snapshot);
			raw[CLIENT_PROJECT_KEY] = {
				version: CLIENT_PROJECT_VERSION,
				savedAt: new Date().toISOString(),
				renderModelGzipBase64: await gzipBase64Utf8(JSON.stringify(snapshot))
			};
			return encodeBase64Utf8(JSON.stringify(raw));
		}
	}

	function serializeCompatibilityEdits(previous: unknown, model: RenderModel): JsonRecord {
		const edits: JsonRecord = previous && typeof previous === 'object' ? structuredClone(previous as JsonRecord) : {};
		edits.centerEdits = model.topology.centers
			.slice()
			.sort((a, b) => a.index - b.index)
			.map(center => ({
				...(center.isWater ? { isWater: true } : {}),
				...(center.isLake ? { isLake: true } : {}),
				...(center.regionId != null ? { regionId: center.regionId } : {})
			}));
		edits.regionEdits = model.regions.map(region => ({ regionId: region.id, color: rgbaString(region.color) }));
		edits.roads = model.roads.map(road => ({ path: road.points.map(pointString) }));
		edits.rivers = model.rivers.map(river => ({
			nodes: river.nodes.map(node => ({
				loc: pointString([node.x, node.y]),
				widthToNext: Math.trunc(node.widthLevelToNext || 0),
				seedToNext: String(node.seedToNext || '0'),
				...(Number.isInteger(node.edgeIndexToNext) && node.edgeIndexToNext >= 0 ? { edgeIndexToNext: node.edgeIndexToNext } : {})
			}))
		}));
		edits.textEdits = model.texts.map(text => ({
			text: text.text,
			...(text.generated ? { generated: true } : {}),
			locationX: text.x,
			locationY: text.y,
			type: String(text.textType || 'Other mountains').replaceAll('_', ' '),
			...(text.angle ? { angle: text.angle } : {}),
			...(text.curvature ? { curvature: text.curvature } : {}),
			...(text.spacing ? { spacing: text.spacing } : {}),
			...(text.backgroundFade ? { backgroundFade: text.backgroundFade } : {})
		}));
		edits.hasInitializedRivers = true;
		return edits;
	}

	function buildRenderModel(raw: JsonRecord, projectName: string, rawText: string, resources: GenerationResources | null = null): RenderModel {
		const embeddedSeed = extractLong(rawText, 'randomSeed') || stringLong(raw.randomSeed, '1');
		const requestedWidth = positiveInt(raw.generatedWidth, 2048);
		const requestedHeight = positiveInt(raw.generatedHeight, requestedWidth);
		const resolution = positiveNumber(raw.resolution, 1);
		const interiorWidth = Math.max(256, Math.round(requestedWidth * resolution));
		const interiorHeight = Math.max(256, Math.round(requestedHeight * resolution));
		const borderPadding = 0;
		const mapWidth = interiorWidth + borderPadding * 2;
		const mapHeight = interiorHeight + borderPadding * 2;
		const worldSize = Math.max(64, Math.min(14000, positiveInt(raw.worldSize, defaultWorldSize(Math.max(interiorWidth, interiorHeight)))));
		const graph = generateGraph(worldSize, interiorWidth, interiorHeight, embeddedSeed, positiveNumber(raw.lloydRelaxationsScale, 0.1));
		const centerEdits = Array.isArray(raw.edits?.centerEdits) ? raw.edits.centerEdits : [];
		const regionEdits = Array.isArray(raw.edits?.regionEdits) ? raw.edits.regionEdits : [];
		const generatedState = centerEdits.length === graph.centers.length
			? stateFromCenterEdits(centerEdits)
			: generateTerrainState(graph.centers, raw, embeddedSeed);
		for (const center of graph.centers) {
			const state = generatedState[center.index];
			center.isWater = Boolean(state?.isWater);
			center.isLake = Boolean(state?.isLake);
			center.regionId = state?.regionId == null ? null : Number(state.regionId);
		}
		const regions = buildRegions(graph.centers, regionEdits, raw, embeddedSeed);
		refreshEdgeFlags(graph.edges, graph.centers);
		const settings = renderSettings(raw, mapWidth, mapHeight, interiorWidth, interiorHeight, borderPadding, embeddedSeed);
		const model: RenderModel = {
			ok: true,
			metadata: {
				width: mapWidth,
				height: mapHeight,
				resolution,
				borderPadding,
				revision: 0,
				projectName,
				clientNative: true,
				textStyles: settings.textStyles,
				landColor: rgbaCss(settings.landColor),
				oceanColor: rgbaCss(settings.oceanColor),
				requestedRegionCount: positiveInt(raw.regionCount, Math.max(4, Math.round(graph.centers.length / 250))),
				generatedRegionCount: regions.length,
				logging: {}
			},
			settings,
			topology: graph,
			regions,
			roads: parseRoads(raw.edits?.roads),
			rivers: parseRivers(raw.edits?.rivers),
			texts: parseTexts(raw.edits?.textEdits),
			icons: [],
			images: emptyImages()
		};
		if (!raw.__clientBlank) generateVisualFeatures(model, raw, embeddedSeed, resources);
		return model;
	}

	function generateGraph(count: number, width: number, height: number, seed: string, lloydScale: number): TopologyModel {
		const rootRandom = new JavaRandom(seed);
		const graphRandom = new JavaRandom(rootRandom.nextLong());
		let sites = Array.from({ length: count }, () => ({ x: graphRandom.nextDouble() * width, y: graphRandom.nextDouble() * height }));
		let cells = voronoiCells(sites, width, height);
		if (lloydScale > 0) {
			sites = sites.map((site, index) => averagePolygon(cells[index], site));
			cells = voronoiCells(sites, width, height);
		}
		return graphFromCells(sites, cells, width, height, graphRandom);
	}

	function voronoiCells(sites: Site[], width: number, height: number): PointTuple[][] {
		const areaPerSite = (width * height) / Math.max(1, sites.length);
		const bucketSize = Math.max(8, Math.sqrt(areaPerSite) * 1.65);
		const cols = Math.max(1, Math.ceil(width / bucketSize));
		const rows = Math.max(1, Math.ceil(height / bucketSize));
		const buckets: number[][] = Array.from({ length: cols * rows }, () => []);
		for (let index = 0; index < sites.length; index++) {
			const site = sites[index];
			const bx = clampInt(Math.floor(site.x / bucketSize), 0, cols - 1);
			const by = clampInt(Math.floor(site.y / bucketSize), 0, rows - 1);
			buckets[by * cols + bx].push(index);
		}
		const result: PointTuple[][] = new Array(sites.length);
		for (let index = 0; index < sites.length; index++) {
			const site = sites[index];
			const bx = clampInt(Math.floor(site.x / bucketSize), 0, cols - 1);
			const by = clampInt(Math.floor(site.y / bucketSize), 0, rows - 1);
			const candidates: { index: number; d2: number }[] = [];
			for (let ring = 0; ring <= 6 && candidates.length < 56; ring++) {
				const minX = Math.max(0, bx - ring), maxX = Math.min(cols - 1, bx + ring);
				const minY = Math.max(0, by - ring), maxY = Math.min(rows - 1, by + ring);
				for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
					if (ring > 0 && x > minX && x < maxX && y > minY && y < maxY) continue;
					for (const other of buckets[y * cols + x]) {
						if (other === index) continue;
						const dx = sites[other].x - site.x, dy = sites[other].y - site.y;
						candidates.push({ index: other, d2: dx * dx + dy * dy });
					}
				}
			}
			candidates.sort((a, b) => a.d2 - b.d2);
			let polygon: PointTuple[] = [[0, 0], [width, 0], [width, height], [0, height]];
			for (const candidate of candidates.slice(0, 64)) {
				const other = sites[candidate.index];
				const nx = other.x - site.x, ny = other.y - site.y;
				const c = (other.x * other.x + other.y * other.y - site.x * site.x - site.y * site.y) / 2;
				polygon = clipHalfPlane(polygon, nx, ny, c);
				if (polygon.length < 3) break;
			}
			result[index] = dedupePolygon(polygon);
		}
		return result;
	}

	function clipHalfPlane(polygon: PointTuple[], nx: number, ny: number, c: number): PointTuple[] {
		if (!polygon.length) return polygon;
		const output: PointTuple[] = [];
		let previous = polygon[polygon.length - 1];
		let previousValue = nx * previous[0] + ny * previous[1] - c;
		let previousInside = previousValue <= 1e-7;
		for (const current of polygon) {
			const currentValue = nx * current[0] + ny * current[1] - c;
			const currentInside = currentValue <= 1e-7;
			if (currentInside !== previousInside) {
				const denominator = previousValue - currentValue;
				const t = Math.abs(denominator) < 1e-14 ? 0.5 : previousValue / denominator;
				output.push([
					previous[0] + (current[0] - previous[0]) * t,
					previous[1] + (current[1] - previous[1]) * t
				]);
			}
			if (currentInside) output.push(current);
			previous = current;
			previousValue = currentValue;
			previousInside = currentInside;
		}
		return output;
	}

	function graphFromCells(sites: Site[], cells: PointTuple[][], width: number, height: number, rand: JavaRandom): TopologyModel {
		const corners = new Map<string, WorkingCorner>();
		const cellCornerKeys: string[][] = new Array(cells.length);
		let cornerId = 0;
		for (let centerIndex = 0; centerIndex < cells.length; centerIndex++) {
			const keys: string[] = [];
			for (const [x0, y0] of cells[centerIndex]) {
				const x = snapBoundary(x0, width), y = snapBoundary(y0, height);
				const key = `${Math.round(x * 1000)}:${Math.round(y * 1000)}`;
				let corner = corners.get(key);
				if (!corner) {
					corner = { id: cornerId++, x, y, border: onBorder(x, y, width, height), touches: new Set() };
					corners.set(key, corner);
				}
				corner.touches.add(centerIndex);
				keys.push(key);
			}
			cellCornerKeys[centerIndex] = dedupeKeys(keys);
		}
		for (const corner of corners.values()) {
			if (corner.border || !corner.touches.size) continue;
			let x = 0, y = 0;
			for (const centerIndex of corner.touches) { x += sites[centerIndex].x; y += sites[centerIndex].y; }
			corner.x = x / corner.touches.size;
			corner.y = y / corner.touches.size;
		}

		const edgeMap = new Map<string, { index: number; v0: WorkingCorner; v1: WorkingCorner; d0: number | null; d1: number | null }>();
		const centers: CenterModel[] = [];
		for (let centerIndex = 0; centerIndex < sites.length; centerIndex++) {
			const keys = cellCornerKeys[centerIndex];
			const polygon = keys.map(key => corners.get(key)!).filter(Boolean).map(c => [c.x, c.y] as PointTuple);
			const centerPoint = averagePolygon(polygon, sites[centerIndex]);
			centers.push({ index: centerIndex, x: centerPoint.x, y: centerPoint.y, isWater: false, isLake: false,
				isBorder: polygon.some(point => onBorder(point[0], point[1], width, height)), regionId: null, neighbors: [], pieces: [], polygon });
			for (let pointIndex = 0; pointIndex < keys.length; pointIndex++) {
				const a = corners.get(keys[pointIndex]);
				const b = corners.get(keys[(pointIndex + 1) % keys.length]);
				if (!a || !b || a.id === b.id) continue;
				const min = Math.min(a.id, b.id), max = Math.max(a.id, b.id);
				const edgeKey = `${min}:${max}`;
				const existing = edgeMap.get(edgeKey);
				if (existing) {
					if (existing.d0 !== centerIndex && existing.d1 == null) existing.d1 = centerIndex;
				} else edgeMap.set(edgeKey, { index: edgeMap.size, v0: a.id <= b.id ? a : b, v1: a.id <= b.id ? b : a, d0: centerIndex, d1: null });
			}
		}
		const edges: EdgeModel[] = [];
		for (const entry of edgeMap.values()) {
			const { index, v0, v1, d0, d1 } = entry;
			if (d0 != null && d1 != null) {
				centers[d0].neighbors.push(d1);
				centers[d1].neighbors.push(d0);
			}
			const points = noisyEdgePoints(v0, v1, rand, width, height);
			edges.push({ index, d0, d1, river: 0, coast: false, lakeShore: false, regionBoundary: false,
				v0: v0.id, v1: v1.id, v0Point: [v0.x, v0.y], v1Point: [v1.x, v1.y], points });
		}
		for (const center of centers) {
			center.neighbors.sort((a, b) => a - b);
			center.pieces = center.polygon?.map((point, index) => ({ edgeIndex: -1, points: [[center.x, center.y], point, center.polygon![(index + 1) % center.polygon!.length]] })) || [];
		}
		return { centers, edges };
	}

	function noisyEdgePoints(a: WorkingCorner, b: WorkingCorner, rand: JavaRandom, width: number, height: number): PointTuple[] {
		if (a.border && b.border && (Math.abs(a.x - b.x) < 1e-6 || Math.abs(a.y - b.y) < 1e-6)) return [[a.x, a.y], [b.x, b.y]];
		const dx = b.x - a.x, dy = b.y - a.y;
		const length = Math.hypot(dx, dy);
		if (length < 10) return [[a.x, a.y], [b.x, b.y]];
		const nx = -dy / length, ny = dx / length;
		const jitter = Math.min(length * 0.08, Math.min(width, height) / 800);
		const j1 = (rand.nextDouble() - 0.5) * 2 * jitter;
		const j2 = (rand.nextDouble() - 0.5) * 2 * jitter;
		return [[a.x, a.y], [a.x + dx / 3 + nx * j1, a.y + dy / 3 + ny * j1], [a.x + dx * 2 / 3 + nx * j2, a.y + dy * 2 / 3 + ny * j2], [b.x, b.y]];
	}

	function stateFromCenterEdits(edits: JsonRecord[]): { isWater: boolean; isLake: boolean; regionId: number | null }[] {
		return edits.map(edit => ({ isWater: edit?.isWater === true, isLake: edit?.isLake === true, regionId: edit?.regionId == null ? null : Number(edit.regionId) }));
	}

	function generateTerrainState(centers: CenterModel[], raw: JsonRecord, seed: string): { isWater: boolean; isLake: boolean; regionId: number | null }[] {
		const blank = raw.__clientBlank === true;
		if (blank) return centers.map(() => ({ isWater: true, isLake: false, regionId: null }));
		const width = Math.max(...centers.map(center => center.x), 1);
		const height = Math.max(...centers.map(center => center.y), 1);
		const rand = new JavaRandom(BigInt(seed) ^ 0x6a09e667f3bcc909n);
		const blobCount = 4 + rand.nextInt(4);
		const blobs = Array.from({ length: blobCount }, () => ({
			x: width * (0.18 + rand.nextDouble() * 0.64), y: height * (0.18 + rand.nextDouble() * 0.64),
			rx: width * (0.13 + rand.nextDouble() * 0.17), ry: height * (0.13 + rand.nextDouble() * 0.17), weight: 0.78 + rand.nextDouble() * 0.5
		}));
		const land = new Set<number>();
		for (const center of centers) {
			// Nortantis forces ocean around the generated graph. Keep a deterministic
			// ocean frame so continents never look clipped by the image bounds.
			const edgeDistance = Math.min(center.x / width, center.y / height, (width - center.x) / width, (height - center.y) / height);
			if (edgeDistance < 0.065) continue;
			let field = -0.72;
			for (const blob of blobs) {
				const dx = (center.x - blob.x) / blob.rx, dy = (center.y - blob.y) / blob.ry;
				field = Math.max(field, blob.weight - Math.sqrt(dx * dx + dy * dy));
			}
			const coastNoise = hashNoise(center.x / width, center.y / height, seed);
			const edgeFalloff = Math.min(1, Math.max(0, (edgeDistance - 0.065) / 0.08));
			if (field + coastNoise * 0.2 + (edgeFalloff - 1) * 0.55 > 0) land.add(center.index);
		}
		const requestedRegionCount = Math.max(1, Math.min(80, positiveInt(raw.regionCount, Math.max(4, Math.round(centers.length / 250)))));
		const regionCount = Math.min(requestedRegionCount, Math.max(1, land.size));
		const regionSeeds = chooseRegionSeeds(centers, land, regionCount, rand);
		const assignments = assignRegionsByGraph(centers, land, regionSeeds);
		return centers.map(center => land.has(center.index)
			? { isWater: false, isLake: false, regionId: assignments.get(center.index) ?? 0 }
			: { isWater: true, isLake: false, regionId: null });
	}

	function chooseRegionSeeds(centers: CenterModel[], land: Set<number>, count: number, rand: JavaRandom): number[] {
		const ids = [...land];
		if (!ids.length) return [];
		const selected: number[] = [ids[rand.nextInt(ids.length)]];
		const selectedSet = new Set(selected);
		while (selected.length < count && selected.length < ids.length) {
			let best = -1, bestDistance = -1;
			for (const candidate of ids) {
				if (selectedSet.has(candidate)) continue;
				const c = centers[candidate];
				let minDistance = Number.POSITIVE_INFINITY;
				for (const current of selected) {
					const s = centers[current];
					minDistance = Math.min(minDistance, (c.x - s.x) ** 2 + (c.y - s.y) ** 2);
				}
				// Tiny deterministic jitter prevents grid ordering from biasing ties.
				const score = minDistance * (0.9995 + rand.nextDouble() * 0.001);
				if (score > bestDistance) { bestDistance = score; best = candidate; }
			}
			if (best < 0) break;
			selected.push(best);
			selectedSet.add(best);
		}
		return selected;
	}

	function assignRegionsByGraph(centers: CenterModel[], land: Set<number>, seeds: number[]): Map<number, number> {
		const result = new Map<number, number>();
		const queue: { id: number; region: number }[] = seeds.map((id, region) => ({ id, region }));
		for (const item of queue) result.set(item.id, item.region);
		let cursor = 0;
		while (cursor < queue.length) {
			const current = queue[cursor++];
			for (const neighbor of centers[current.id].neighbors) {
				if (!land.has(neighbor) || result.has(neighbor)) continue;
				result.set(neighbor, current.region);
				queue.push({ id: neighbor, region: current.region });
			}
		}
		// Islands can be disconnected from every seed. Nortantis still allows one
		// country to own several islands, so assign leftovers to nearest seed rather
		// than inventing extra regions. This preserves requested country count.
		for (const id of land) {
			if (result.has(id)) continue;
			const center = centers[id];
			let bestRegion = 0, bestDistance = Number.POSITIVE_INFINITY;
			for (let region = 0; region < seeds.length; region++) {
				const seed = centers[seeds[region]];
				const distance = (center.x - seed.x) ** 2 + (center.y - seed.y) ** 2;
				if (distance < bestDistance) { bestDistance = distance; bestRegion = region; }
			}
			result.set(id, bestRegion);
		}
		return result;
	}

	function buildRegions(centers: CenterModel[], edits: JsonRecord[], raw: JsonRecord, seed: string): RegionModel[] {
		const ids = [...new Set(centers.map(center => center.regionId).filter((id): id is number => id != null))].sort((a, b) => a - b);
		const editColors = new Map<number, Rgba>();
		for (const edit of edits) if (Number.isInteger(Number(edit?.regionId))) editColors.set(Number(edit.regionId), parseColor(edit.color, DEFAULT_REGION_COLOR));
		const base = parseColor(raw.regionBaseColor, DEFAULT_REGION_COLOR);
		const rand = new JavaRandom(extractLong(JSON.stringify(raw), 'regionsRandomSeed') || (BigInt(seed) ^ 0x510e527fade682d1n).toString());
		return ids.map(id => ({ id, color: editColors.get(id) || varyColor(base, rand) }));
	}

	function refreshEdgeFlags(edges: EdgeModel[], centers: CenterModel[]): void {
		for (const edge of edges) {
			const a = edge.d0 == null ? null : centers[edge.d0];
			const b = edge.d1 == null ? null : centers[edge.d1];
			edge.coast = Boolean(a && b && a.isWater !== b.isWater && !(a.isLake || b.isLake));
			edge.lakeShore = Boolean(a && b && a.isWater !== b.isWater && (a.isLake || b.isLake));
			edge.regionBoundary = Boolean(a && b && !a.isWater && !b.isWater && a.regionId != null && b.regionId != null && a.regionId !== b.regionId);
		}
	}

	function renderSettings(raw: JsonRecord, mapWidth: number, mapHeight: number, interiorWidth: number, interiorHeight: number, borderPadding: number, seed: string): RenderSettings {
		const resolution = positiveNumber(raw.resolution, 1);
		const sizeMultiplier = (8 / 3) * resolution;
		const rounded = Math.round(sizeMultiplier * 10) / 10;
		return {
			resolution, mapWidth, mapHeight, interiorWidth, interiorHeight, borderPadding,
			lineStyle: normalizeLineStyle(raw.lineStyle),
			drawRegionColors: raw.drawRegionColors !== false,
			drawRegionBoundaries: raw.drawRegionBoundaries !== false,
			drawRoads: raw.drawRoads !== false,
			drawText: raw.drawText !== false,
			drawGridOverlay: raw.drawGridOverlay === true,
			drawGrunge: raw.drawGrunge !== false,
			frayedBorder: raw.frayedBorder === true,
			drawOceanEffectsInLakes: raw.drawOceanEffectsInLakes === true,
			coastShadingLevel: Math.max(0, positiveNumber(raw.coastShadingLevel, 2)),
			oceanWavesLevel: Math.max(0, positiveNumber(raw.oceanWavesLevel, 2)),
			oceanShadingLevel: Math.max(0, positiveNumber(raw.oceanShadingLevel, 2)),
			oceanWavesType: normalizeOceanWaves(raw.oceanEffect),
			concentricWaveCount: Math.max(0, positiveInt(raw.concentricWaveCount, 3)),
			jitterToConcentricWaves: raw.jitterToConcentricWaves === true,
			brokenLinesForConcentricWaves: raw.brokenLinesForConcentricWaves === true,
			fadeConcentricWaves: raw.fadeConcentricWaves === true,
			backgroundRandomSeed: stringLong(raw.backgroundRandomSeed, seed), randomSeed: seed,
			coastlineWidth: positiveNumber(raw.coastlineWidth, 1), grungeWidth: Math.max(0, positiveNumber(raw.grungeWidth, 720)), frayedBorderBlurLevel: Math.max(0, positiveNumber(raw.frayedBorderBlurLevel, 0)),
			frayedBorderColor: parseColor(raw.frayedBorderColor, [0,0,0,0]),
			coastlineColor: parseColor(raw.coastlineColor, DEFAULT_DARK),
			coastShadingColor: parseColor(raw.coastShadingColor, [59, 47, 37, 90]),
			oceanWavesColor: parseColor(raw.oceanWavesColor, [245, 239, 209, 130]),
			oceanShadingColor: parseColor(raw.oceanShadingColor, [40, 64, 73, 90]),
			riverColor: parseColor(raw.riverColor, [52, 92, 121, 255]),
			roadColor: parseColor(raw.roadColor, [73, 55, 39, 230]),
			regionBoundaryColor: parseColor(raw.regionBoundaryColor, [91, 70, 52, 210]),
			landColor: parseColor(raw.landColor, DEFAULT_LAND), oceanColor: parseColor(raw.oceanColor, DEFAULT_OCEAN),
			textColor: parseColor(raw.textColor, [55, 47, 38, 255]), boldBackgroundColor: parseColor(raw.boldBackgroundColor, [245, 239, 209, 210]),
			regionBoundaryStyle: parseStroke(raw.regionBoundaryStyle, { type: 'Solid', width: rounded }),
			roadStyle: parseStroke(raw.roadStyle, { type: 'Dots', width: Math.max(1, rounded) }),
			textStyles: textStyles(raw),
			landColorizeAlgorithm: 'algorithm3',
			constants: { sizeMultiplier, sizeMultiplierRounded: rounded, coastlineShadingScale: 1, concentricWaveWidthBetweenWaves: 4,
				concentricWaveLineWidth: 1, regionBlurColorScale: 0.72 }
		};
	}


	function generateVisualFeatures(model: RenderModel, raw: JsonRecord, seed: string, resources: GenerationResources | null): void {
		const centers = model.topology.centers;
		const land = centers.filter(center => !center.isWater);
		if (!land.length) return;
		const random = new JavaRandom(BigInt(seed) ^ 0x3c6ef372fe94f82bn);
		const distances = distanceFromWater(centers);
		const averageSpacing = averageNeighborSpacing(centers);
		const occupied = new Set<number>();
		const mountains: CenterModel[] = [];
		const hills: CenterModel[] = [];
		const trees: CenterModel[] = [];

		const reliefCandidates = land.slice().sort((a, b) => {
			const aScore = distances[a.index] * 2 + generatedNoise(a, seed, 17);
			const bScore = distances[b.index] * 2 + generatedNoise(b, seed, 17);
			return bScore - aScore || a.index - b.index;
		});
		const mountainTarget = Math.max(6, Math.min(72, Math.round(land.length / 95)));
		for (const center of reliefCandidates) {
			if (mountains.length >= mountainTarget) break;
			if (distances[center.index] < 3 || generatedNoise(center, seed, 23) < 0.12) continue;
			if (center.neighbors.some(id => occupied.has(id))) continue;
			mountains.push(center); occupied.add(center.index);
		}
		const hillTarget = Math.max(4, Math.min(60, Math.round(land.length / 150)));
		for (const center of reliefCandidates.slice().reverse()) {
			if (hills.length >= hillTarget) break;
			if (distances[center.index] < 2 || occupied.has(center.index) || generatedNoise(center, seed, 31) < 0.35) continue;
			if (center.neighbors.some(id => occupied.has(id))) continue;
			hills.push(center); occupied.add(center.index);
		}

		const treeTarget = Math.max(20, Math.min(360, Math.round(land.length * 0.095)));
		for (const center of land) {
			if (trees.length >= treeTarget) break;
			if (occupied.has(center.index) || distances[center.index] < 1) continue;
			const moisture = generatedNoise(center, seed, 47) + Math.min(0.4, 1 / Math.max(1, distances[center.index]));
			if (moisture < 0.42) continue;
			trees.push(center); occupied.add(center.index);
		}

		const cities = chooseCities(model, distances, seed);
		for (const center of cities) occupied.add(center.index);
		const iconScale = Math.max(14, averageSpacing * 1.55);
		const mountainAssets = generationAssets(resources, 'mountains', /mountain|peak|volcano/i);
		const hillAssets = generationAssets(resources, 'mountains', /hill/i);
		const treeAssets = generationAssets(resources, 'trees');
		const cityAssets = generationAssets(resources, 'cities');
		model.icons = [
			...mountains.map((center, index) => assetIcon(center, iconScale * 1.35, chooseGenerationAsset(mountainAssets.length ? mountainAssets : generationAssets(resources, 'mountains'), index, center, seed), resources?.artPack)),
			...hills.map((center, index) => assetIcon(center, iconScale, chooseGenerationAsset(hillAssets.length ? hillAssets : mountainAssets, index, center, seed), resources?.artPack)),
			...trees.map((center, index) => assetIcon(center, iconScale * 0.58, chooseGenerationAsset(treeAssets, index, center, seed), resources?.artPack)),
			...cities.map((center, index) => assetIcon(center, iconScale * 0.82, chooseGenerationAsset(cityAssets, index, center, seed), resources?.artPack))
		].filter((icon): icon is IconModel => Boolean(icon));

		if (!model.rivers.length) model.rivers = generateRivers(model, mountains, distances, seed);
		if (!model.roads.length) model.roads = generateRoads(model, cities);
		if (!model.texts.length && model.settings.drawText) model.texts = generateTexts(model, cities, mountains, random, resources?.names || null);
		model.metadata.generatedMountainCount = mountains.length;
		model.metadata.generatedForestCount = trees.length;
		model.metadata.generatedCityCount = cities.length;
		model.metadata.generatedRiverCount = model.rivers.length;
		model.metadata.generatedRoadCount = model.roads.length;
		model.metadata.generatedTextCount = model.texts.length;
		model.metadata.clientGenerationVersion = CLIENT_GENERATION_VERSION;
		model.metadata.generationLocale = resources?.names?.locale || normalizeNameLocale(raw.nameLocale);
		model.metadata.generationAssetSource = 'installed-art-pack';
		model.metadata.generatedAssetIconCount = model.icons.filter(icon => Boolean(icon.imageBase64) && !icon.proceduralKind).length;
		model.metadata.proceduralIconCount = model.icons.filter(icon => Boolean(icon.proceduralKind)).length;
	}


	function generationResourcesUsable(resources: GenerationResources | null, locale: string): boolean {
		if (!resources?.ok) return false;
		if (!(resources.icons?.mountains?.length > 0) || !(resources.icons?.trees?.length > 0) || !(resources.icons?.cities?.length > 0)) return false;
		const names = resources.names;
		if (!names || !names.placeNames?.length) return false;
		if (normalizeNameLocale(locale) === 'ru') {
			if (names.locale !== 'ru' || !names.regionNames?.length) return false;
			const sample = [...names.placeNames.slice(0, 80), ...names.regionNames.slice(0, 80)].join(' ');
			if (!/[А-Яа-яЁё]/u.test(sample)) return false;
		}
		return true;
	}

	function needsGeneratedFeatureUpgrade(model: RenderModel, locale: string): boolean {
		if (model.icons.some(icon => Boolean(icon.proceduralKind))) return true;
		const generatedCount = Math.max(0, Math.min(model.texts.length, Number(model.metadata.generatedTextCount || 0)));
		if (generatedCount > 0) {
			if (Number(model.metadata.clientGenerationVersion || 0) < CLIENT_GENERATION_VERSION) return true;
			if (normalizeNameLocale(model.metadata.generationLocale) !== normalizeNameLocale(locale)) return true;
			if (normalizeNameLocale(locale) === 'ru' && model.texts.slice(0, generatedCount).some(text => /[A-Za-z]{3,}/.test(text.text))) return true;
			if (model.texts.slice(0, generatedCount).some(text => !text.generated)) return true;
		}
		return false;
	}

	function upgradeLegacyGeneratedFeatures(model: RenderModel, seed: string, resources: GenerationResources): void {
		const centers = model.topology.centers;
		const nearestCenter = (x: number, y: number): CenterModel | null => {
			let best: CenterModel | null = null; let bestDistance = Number.POSITIVE_INFINITY;
			for (const center of centers) {
				const distance = Math.hypot(center.x - x, center.y - y);
				if (distance < bestDistance) { best = center; bestDistance = distance; }
			}
			return best;
		};
		model.icons = model.icons.map((icon, index) => {
			if (!icon.proceduralKind) return icon;
			const kind = icon.proceduralKind;
			const type = kind === 'tree' ? 'trees' : kind === 'city' ? 'cities' : kind === 'dune' ? 'sand' : 'mountains';
			let assets = generationAssets(resources, type);
			if (kind === 'hill') assets = generationAssets(resources, type, /hill/i).concat(assets);
			else if (kind === 'mountain') assets = generationAssets(resources, type, /mountain|peak|volcano/i).concat(assets);
			const center = nearestCenter(icon.centerX, icon.centerY);
			const asset = center ? chooseGenerationAsset(assets, index, center, seed) : assets[index % Math.max(1, assets.length)] || null;
			if (!asset?.imageBase64) return icon;
			return {
				type: asset.type, artPack: resources.artPack, groupId: asset.group, iconName: asset.name,
				x: icon.centerX - icon.width / 2, y: icon.centerY - icon.height / 2,
				centerX: icon.centerX, centerY: icon.centerY, width: icon.width, height: icon.height,
				imageBase64: asset.imageBase64, contentMaskBase64: '', shadingMaskBase64: ''
			};
		});

		const generatedCount = Math.max(0, Math.min(model.texts.length, Number(model.metadata.generatedTextCount || 0)));
		if (generatedCount > 0) {
			const cityCenters = uniqueCentersForIcons(model, 'cities', nearestCenter);
			const mountainCenters = uniqueCentersForIcons(model, 'mountains', nearestCenter);
			const random = new JavaRandom(BigInt(seed) ^ 0x3c6ef372fe94f82bn);
			const manualTexts = model.texts.slice(generatedCount).map(text => ({ ...text, generated: false }));
			const regenerated = generateTexts(model, cityCenters.length ? cityCenters : chooseCities(model, distanceFromWater(centers), seed), mountainCenters, random, resources.names);
			model.texts = [...regenerated, ...manualTexts].map((text, index) => ({ ...text, index }));
			model.metadata.generatedTextCount = regenerated.length;
		}
		model.metadata.clientGenerationVersion = CLIENT_GENERATION_VERSION;
		model.metadata.generationLocale = resources.names.locale;
		model.metadata.generationAssetSource = 'installed-art-pack';
		model.metadata.generatedAssetIconCount = model.icons.filter(icon => Boolean(icon.imageBase64) && !icon.proceduralKind).length;
		model.metadata.proceduralIconCount = model.icons.filter(icon => Boolean(icon.proceduralKind)).length;
	}

	function uniqueCentersForIcons(
		model: RenderModel,
		type: string,
		nearestCenter: (x: number, y: number) => CenterModel | null
	): CenterModel[] {
		const result: CenterModel[] = []; const seen = new Set<number>();
		for (const icon of model.icons) {
			if (icon.type !== type) continue;
			const center = nearestCenter(icon.centerX, icon.centerY);
			if (!center || seen.has(center.index)) continue;
			seen.add(center.index); result.push(center);
		}
		return result;
	}

	function distanceFromWater(centers: CenterModel[]): Int32Array {
		const result = new Int32Array(centers.length);
		result.fill(-1);
		const queue: number[] = [];
		for (const center of centers) if (center.isWater) { result[center.index] = 0; queue.push(center.index); }
		let cursor = 0;
		while (cursor < queue.length) {
			const id = queue[cursor++];
			for (const neighbor of centers[id].neighbors) {
				if (result[neighbor] >= 0) continue;
				result[neighbor] = result[id] + 1;
				queue.push(neighbor);
			}
		}
		return result;
	}

	function averageNeighborSpacing(centers: CenterModel[]): number {
		let total = 0, count = 0;
		for (const center of centers) {
			for (const neighborId of center.neighbors) {
				if (neighborId <= center.index) continue;
				const neighbor = centers[neighborId];
				if (!neighbor) continue;
				total += Math.hypot(center.x - neighbor.x, center.y - neighbor.y);
				if (++count >= 800) return total / count;
			}
		}
		return count ? total / count : 28;
	}

	function generatedNoise(center: CenterModel, seed: string, salt: number): number {
		return (hashNoise(center.x * 0.0017 + salt * 0.013, center.y * 0.0019 - salt * 0.017, (BigInt(seed) ^ BigInt(salt * 104729)).toString()) + 1) / 2;
	}

	function generationAssets(resources: GenerationResources | null, type: string, preferred?: RegExp): GenerationAssetResource[] {
		const assets = resources?.icons?.[type] || [];
		if (!preferred) return assets;
		return assets.filter(asset => preferred.test(`${asset.group} ${asset.name}`));
	}

	function chooseGenerationAsset(assets: GenerationAssetResource[], index: number, center: CenterModel, seed: string): GenerationAssetResource | null {
		if (!assets.length) return null;
		const offset = Math.abs(Math.trunc(generatedNoise(center, seed, 101 + index % 17) * 100000));
		return assets[(index + offset) % assets.length] || null;
	}

	function assetIcon(center: CenterModel, size: number, asset: GenerationAssetResource | null, artPack = 'nortantis'): IconModel | null {
		if (!asset?.imageBase64) return null;
		return { type: asset.type, artPack, groupId: asset.group, iconName: asset.name,
			x: center.x - size / 2, y: center.y - size / 2, centerX: center.x, centerY: center.y, width: size, height: size,
			imageBase64: asset.imageBase64, contentMaskBase64: '', shadingMaskBase64: '' };
	}

	function chooseCities(model: RenderModel, distances: Int32Array, seed: string): CenterModel[] {
		const byRegion = new Map<number, CenterModel[]>();
		for (const center of model.topology.centers) {
			if (center.isWater || center.regionId == null) continue;
			let list = byRegion.get(center.regionId);
			if (!list) { list = []; byRegion.set(center.regionId, list); }
			list.push(center);
		}
		const cities: CenterModel[] = [];
		const spacing = averageNeighborSpacing(model.topology.centers);
		for (const [regionId, members] of [...byRegion].sort((a, b) => a[0] - b[0])) {
			let x = 0, y = 0;
			for (const center of members) { x += center.x; y += center.y; }
			x /= members.length; y /= members.length;
			let best = members[0], bestScore = Number.POSITIVE_INFINITY;
			for (const center of members) {
				const centroid = Math.hypot(center.x - x, center.y - y);
				const coastPreference = Math.abs(Math.max(1, distances[center.index]) - 2) * spacing * 0.35;
				const jitter = generatedNoise(center, seed, 71 + regionId) * 6;
				const score = centroid + coastPreference + jitter;
				if (score < bestScore) { best = center; bestScore = score; }
			}
			cities.push(best);
		}
		return cities;
	}

	function generateRivers(model: RenderModel, mountains: CenterModel[], distances: Int32Array, seed: string): RiverModel[] {
		const centers = model.topology.centers;
		const starts = mountains.slice().sort((a, b) => distances[b.index] - distances[a.index]);
		const target = Math.max(2, Math.min(18, Math.round(Math.sqrt(centers.filter(center => !center.isWater).length) / 5)));
		const rivers: RiverModel[] = [];
		const usedStarts = new Set<number>();
		for (const start of starts) {
			if (rivers.length >= target) break;
			if (distances[start.index] < 3 || usedStarts.has(start.index)) continue;
			const path: CenterModel[] = [start];
			const visited = new Set<number>([start.index]);
			let current = start;
			for (let step = 0; step < 80 && !current.isWater; step++) {
				const candidates = current.neighbors.map(id => centers[id]).filter(Boolean).filter(center => !visited.has(center.index));
				if (!candidates.length) break;
				candidates.sort((a, b) => {
					const ad = distances[a.index] < 0 ? 9999 : distances[a.index];
					const bd = distances[b.index] < 0 ? 9999 : distances[b.index];
					return ad - bd || generatedNoise(a, seed, 83 + step) - generatedNoise(b, seed, 83 + step);
				});
				const next = candidates.find(candidate => candidate.isWater || distances[candidate.index] < distances[current.index]);
				if (!next) break;
				path.push(next); visited.add(next.index); current = next;
				if (current.isWater) break;
			}
			if (path.length < 4 || !path[path.length - 1].isWater) continue;
			usedStarts.add(start.index);
			const nodes = path.map((center, index) => ({
				x: center.x, y: center.y,
				widthLevelToNext: Math.max(2, 2 + index * 1.6),
				seedToNext: (BigInt(seed) ^ BigInt(start.index * 65537 + index * 8191)).toString(), edgeIndexToNext: -1
			}));
			rivers.push({ nodes });
		}
		return rivers;
	}

	function generateRoads(model: RenderModel, cities: CenterModel[]): RoadModel[] {
		if (cities.length < 2) return [];
		const roads: RoadModel[] = [];
		const connected: CenterModel[] = [cities[0]];
		for (const city of cities.slice(1)) {
			let nearest = connected[0], best = Number.POSITIVE_INFINITY;
			for (const candidate of connected) {
				const distance = Math.hypot(city.x - candidate.x, city.y - candidate.y);
				if (distance < best) { best = distance; nearest = candidate; }
			}
			const ids = shortestLandPath(model.topology.centers, city.index, nearest.index);
			if (ids.length >= 2) roads.push({ points: simplifyCenterPath(ids.map(id => [model.topology.centers[id].x, model.topology.centers[id].y] as PointTuple)) });
			connected.push(city);
		}
		return roads;
	}

	function shortestLandPath(centers: CenterModel[], start: number, target: number): number[] {
		const parent = new Int32Array(centers.length); parent.fill(-2); parent[start] = -1;
		const queue = [start]; let cursor = 0;
		while (cursor < queue.length) {
			const id = queue[cursor++];
			if (id === target) break;
			for (const neighbor of centers[id].neighbors) {
				if (parent[neighbor] !== -2 || centers[neighbor].isWater) continue;
				parent[neighbor] = id; queue.push(neighbor);
			}
		}
		if (parent[target] === -2) return [];
		const result: number[] = [];
		for (let id = target; id >= 0; id = parent[id]) result.push(id);
		return result.reverse();
	}

	function simplifyCenterPath(points: PointTuple[]): PointTuple[] {
		if (points.length <= 3) return points;
		const result: PointTuple[] = [points[0]];
		for (let index = 2; index < points.length; index += 2) result.push(points[index]);
		if (result[result.length - 1] !== points[points.length - 1]) result.push(points[points.length - 1]);
		return result;
	}

	interface LabelBox { left: number; right: number; top: number; bottom: number; }

	class NGramNameGenerator {
		private readonly transitions = new Map<string, string[]>();
		private readonly corpus = new Set<string>();
		private readonly averageLength: number;
		constructor(private readonly random: JavaRandom, names: string[]) {
			const clean = names.map(name => name.trim()).filter(Boolean);
			this.averageLength = clean.length ? clean.reduce((sum, name) => sum + [...name].length, 0) / clean.length : 8;
			for (const original of clean) {
				const name = capitalizeWords(original);
				this.corpus.add(name.toLocaleLowerCase());
				const padded = `^^${name}$`;
				for (let index = 0; index + 2 < padded.length; index++) {
					const key = padded.slice(index, index + 2);
					let values = this.transitions.get(key);
					if (!values) { values = []; this.transitions.set(key, values); }
					values.push(padded[index + 2]);
				}
			}
		}
		generate(): string | null {
			if (!this.transitions.size) return null;
			const minLength = Math.max(3, Math.floor(this.averageLength * 0.48));
			const maxLength = Math.max(minLength + 2, Math.ceil(this.averageLength * 1.7) + 4);
			for (let attempt = 0; attempt < 80; attempt++) {
				let key = '^^'; let value = '';
				for (let step = 0; step < maxLength + 6; step++) {
					const nextValues = this.transitions.get(key);
					if (!nextValues?.length) break;
					const next = nextValues[this.random.nextInt(nextValues.length)];
					if (next === '$') break;
					value += next;
					key = `${key[1]}${next}`;
				}
				value = capitalizeWords(value.trim());
				const length = [...value].length;
				if (length < minLength || length > maxLength || this.corpus.has(value.toLocaleLowerCase())) continue;
				if (value.split(/\s+/u).some(word => [...word].length > Math.max(14, this.averageLength * 1.9))) continue;
				return value;
			}
			return null;
		}
	}

	class ClientNameCreator {
		private readonly place: NGramNameGenerator;
		private readonly person: NGramNameGenerator;
		private readonly region: NGramNameGenerator;
		private readonly used = new Set<string>();
		private fallbackIndex = 0;
		constructor(private readonly random: JavaRandom, private readonly pack: GenerationNamePack | null) {
			const placeNames = pack?.placeNames?.length ? pack.placeNames : [];
			const personNames = pack?.personNames?.length ? pack.personNames : placeNames;
			const regionNames = pack?.regionNames?.length ? pack.regionNames : placeNames;
			this.place = new NGramNameGenerator(random, placeNames);
			this.person = new NGramNameGenerator(random, personNames);
			this.region = new NGramNameGenerator(random, regionNames);
		}
		create(kind: 'region' | 'city' | 'mountain' | 'river'): string {
			for (let attempt = 0; attempt < 60; attempt++) {
				// Java NameCreator uses the place-name generator for cities, mountain ranges and rivers.
				const proper = kind === 'region' ? this.region.generate() : this.place.generate();
				if (!proper) break;
				if (kind === 'region' && this.pack?.regionDisallowedSuffixes?.some(suffix => suffix && proper.toLocaleLowerCase().endsWith(suffix.toLocaleLowerCase()))) continue;
				const candidate = this.decorate(kind, proper);
				const key = candidate.toLocaleLowerCase();
				if (this.used.has(key)) continue;
				this.used.add(key); return candidate;
			}
			const locale = this.pack?.locale || 'ru';
			const index = ++this.fallbackIndex;
			const fallback = locale === 'ru'
				? (kind === 'region' ? `Земля ${index}` : kind === 'city' ? `Город ${index}` : kind === 'mountain' ? `Горы ${index}` : `Река ${index}`)
				: (kind === 'region' ? `Land ${index}` : kind === 'city' ? `City ${index}` : kind === 'mountain' ? `Mountains ${index}` : `River ${index}`);
			this.used.add(fallback.toLocaleLowerCase()); return fallback;
		}
		private decorate(kind: 'region' | 'city' | 'mountain' | 'river', proper: string): string {
			const ru = (this.pack?.locale || 'ru') === 'ru';
			if (kind === 'city') return proper;
			if (kind === 'region') {
				if (!ru) return proper;
				return weighted(this.random, [[0.16, `Королевство ${proper}`], [0.05, `Империя ${proper}`], [0.79, proper]]);
			}
			if (kind === 'mountain') return ru ? weighted(this.random, [[0.55, `Хребет ${proper}`], [0.45, `${proper} хребет`]]) : `${proper} Range`;
			return ru ? weighted(this.random, [[0.75, `Река ${proper}`], [0.25, proper]]) : weighted(this.random, [[0.75, `${proper} River`], [0.25, proper]]);
		}
	}

	function weighted(random: JavaRandom, options: Array<[number, string]>): string {
		const value = random.nextDouble(); let cursor = 0;
		for (const [weight, result] of options) { cursor += weight; if (value <= cursor) return result; }
		return options[options.length - 1][1];
	}

	function capitalizeWords(value: string): string {
		return value.replace(/(^|[\s\-'])\p{L}/gu, part => part.toLocaleUpperCase());
	}

	function generateTexts(model: RenderModel, cities: CenterModel[], mountains: CenterModel[], random: JavaRandom, names: GenerationNamePack | null): TextModel[] {
		const texts: TextModel[] = []; const boxes: LabelBox[] = [];
		const creator = new ClientNameCreator(random, names);
		const byRegion = new Map<number, CenterModel[]>();
		for (const center of model.topology.centers) {
			if (center.isWater || center.regionId == null) continue;
			let list = byRegion.get(center.regionId);
			if (!list) { list = []; byRegion.set(center.regionId, list); }
			list.push(center);
		}
		const spacing = averageNeighborSpacing(model.topology.centers);
		const orderedRegions = [...byRegion].sort((a, b) => a[0] - b[0]);

		// Regions have placement priority. This mirrors Nortantis' collision-first text layout:
		// never accept a label if it intersects a label that has already been accepted.
		for (const [, members] of orderedRegions) {
			let cx = 0, cy = 0;
			for (const center of members) { cx += center.x; cy += center.y; }
			cx /= members.length; cy /= members.length;
			const candidates = members.slice().sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy)).slice(0, 80);
			let placed = false;
			for (let nameAttempt = 0; nameAttempt < 10 && !placed; nameAttempt++) {
				const name = creator.create('region');
				for (const candidate of candidates) {
					if (tryAddGeneratedText(texts, boxes, model, name, 'Region', candidate.x, candidate.y)) { placed = true; break; }
				}
			}
		}

		for (const [regionId] of orderedRegions) {
			const city = cities.find(candidate => candidate.regionId === regionId);
			if (!city) continue;
			const name = creator.create('city');
			for (const [dx, dy] of [[0, spacing * 0.82], [0, -spacing * 0.82], [spacing, 0], [-spacing, 0]] as PointTuple[])
				if (tryAddGeneratedText(texts, boxes, model, name, 'City', city.x + dx, city.y + dy)) break;
		}
		for (let index = 0; index < mountains.length; index += Math.max(5, Math.round(mountains.length / 6))) {
			const mountain = mountains[index]; const name = creator.create('mountain');
			for (const [dx, dy] of [[0, -spacing * 0.95], [spacing * 0.75, -spacing * 0.55], [-spacing * 0.75, -spacing * 0.55]] as PointTuple[])
				if (tryAddGeneratedText(texts, boxes, model, name, 'Mountain_range', mountain.x + dx, mountain.y + dy)) break;
		}
		for (const river of model.rivers.slice(0, 10)) {
			const node = river.nodes[Math.floor(river.nodes.length / 2)]; if (!node) continue;
			const name = creator.create('river');
			for (const [dx, dy] of [[0, 0], [0, spacing * 0.68], [0, -spacing * 0.68]] as PointTuple[])
				if (tryAddGeneratedText(texts, boxes, model, name, 'River', node.x + dx, node.y + dy)) break;
		}
		return texts;
	}

	function tryAddGeneratedText(texts: TextModel[], boxes: LabelBox[], model: RenderModel, text: string, textType: string, x: number, y: number): boolean {
		const box = generatedLabelBox(model, text, textType, x, y);
		if (box.left < 8 || box.top < 8 || box.right > model.settings.interiorWidth - 8 || box.bottom > model.settings.interiorHeight - 8) return false;
		const margin = Math.max(6, (model.settings.textStyles[textType]?.size || 22) * model.settings.constants.sizeMultiplier * 0.2);
		if (boxes.some(other => !(box.right + margin <= other.left || box.left - margin >= other.right || box.bottom + margin <= other.top || box.top - margin >= other.bottom))) return false;
		boxes.push(box); texts.push(textModel(texts.length, text, textType, x, y)); return true;
	}

	function generatedLabelBox(model: RenderModel, text: string, textType: string, x: number, y: number): LabelBox {
		const style = model.settings.textStyles[textType] || model.settings.textStyles.Other_mountains;
		const size = Math.max(8, (style?.size || 22) * model.settings.constants.sizeMultiplier);
		// Deliberately conservative to guarantee no visual overlap across browser font metrics.
		const glyphWidth = style?.italic ? 0.69 : style?.weight >= 700 ? 0.68 : 0.65;
		const width = Math.max(size, [...text].reduce((sum, char) => sum + (char === ' ' ? size * 0.38 : size * glyphWidth), 0));
		const height = size * 1.45;
		return { left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2 };
	}

	function textModel(index: number, text: string, textType: string, x: number, y: number): TextModel {
		return { index, text, textType, generated: true, x, y, angle: 0, curvature: 0, spacing: 0, backgroundFade: 0, colorOverride: null, boldBackgroundColorOverride: null };
	}

	function parseRoads(input: unknown): RoadModel[] {
		if (!Array.isArray(input)) return [];
		return input.map(road => ({ points: Array.isArray(road?.path) ? road.path.map(parsePoint).filter((point: PointTuple | null): point is PointTuple => Boolean(point)) : [] }))
			.filter(road => road.points.length >= 2);
	}

	function parseRivers(input: unknown): RiverModel[] {
		if (!Array.isArray(input)) return [];
		return input.map(river => ({ nodes: Array.isArray(river?.nodes) ? river.nodes.map((node: any) => {
			const point = parsePoint(node?.loc) || [0, 0];
			return { x: point[0], y: point[1], widthLevelToNext: Number(node?.widthToNext || 0), seedToNext: String(node?.seedToNext || '0'), edgeIndexToNext: Number(node?.edgeIndexToNext ?? -1) };
		}) : [] })).filter(river => river.nodes.length > 1);
	}

	function parseTexts(input: unknown): TextModel[] {
		if (!Array.isArray(input)) return [];
		return input.map((text: any, index) => ({ index, text: String(text?.text || ''), textType: String(text?.type || 'Other mountains').replaceAll(' ', '_'), generated: Boolean(text?.generated),
			x: Number(text?.locationX || 0), y: Number(text?.locationY || 0), angle: Number(text?.angle || 0), curvature: Number(text?.curvature || 0),
			spacing: Number(text?.spacing || 0), backgroundFade: Number(text?.backgroundFade || 0), colorOverride: text?.colorOverride ? parseColor(text.colorOverride, DEFAULT_DARK) : null,
			boldBackgroundColorOverride: text?.boldBackgroundColorOverride ? parseColor(text.boldBackgroundColorOverride, [255,255,255,220]) : null }));
	}

	function emptyImages(): RenderImagesModel {
		return { land: null, landBase: null, landColoredBeforeIcons: null, ocean: null, mapBeforeText: null, textBackground: null, grunge: null, frayedBorderBlur: null, frayedBorderMask: null };
	}

	function textStyles(raw: JsonRecord): Record<string, TextStyleModel> {
		const style = (font: unknown, size: number, weight: number, italic: boolean, boldBackground: boolean): TextStyleModel => {
			const parsed = parseFont(font, size, weight, italic);
			return { ...parsed, boldBackground, color: rgbaCss(parseColor(raw.textColor, [55,47,38,255])), boldBackgroundColor: rgbaCss(parseColor(raw.boldBackgroundColor, [245,239,209,210])) };
		};
		return {
			Title: style(raw.titleFont, 54, 700, false, true), Region: style(raw.regionFont, 38, 700, false, true),
			Mountain_range: style(raw.mountainRangeFont, 32, 400, true, false), Other_mountains: style(raw.otherMountainsFont, 24, 400, true, false),
			City: style(raw.citiesFont, 22, 700, false, false), Lake: style(raw.riverFont, 22, 400, true, false), River: style(raw.riverFont, 22, 400, true, false)
		};
	}

	function parseFont(value: unknown, fallbackSize: number, fallbackWeight: number, fallbackItalic: boolean): Pick<TextStyleModel, 'fontFamily'|'fontName'|'size'|'weight'|'italic'> {
		const parts = typeof value === 'string' ? value.split('\t') : [];
		const family = parts[0] || 'Georgia';
		const style = Number(parts[1] || 0);
		return { fontFamily: family, fontName: family, size: positiveNumber(parts[2], fallbackSize), weight: style === 1 || style === 3 ? 700 : fallbackWeight,
			italic: style === 2 || style === 3 ? true : fallbackItalic };
	}

	function parseStroke(value: any, fallback: StrokeModel): StrokeModel {
		if (!value || typeof value !== 'object') return fallback;
		const rawType = String(value.type || fallback.type).replaceAll(' ', '_');
		const type: StrokeType = rawType === 'Dashes' || rawType === 'Rounded_Dashes' || rawType === 'Dots' ? rawType : 'Solid';
		return { type, width: positiveNumber(value.width, fallback.width) };
	}

	function normalizeLineStyle(value: unknown): LineStyle {
		const normalized = String(value || 'Splines').replaceAll(' ', '_');
		return normalized === 'Jagged' || normalized === 'SplinesWithSmoothedCoastlines' ? normalized : 'Splines';
	}
	function normalizeOceanWaves(value: unknown): OceanWaves {
		const normalized = String(value || 'Ripples').replaceAll(' ', '');
		if (normalized === 'Blur' || normalized === 'Ripples' || normalized === 'ConcentricWaves' || normalized === 'FadingConcentricWaves' || normalized === 'None') return normalized;
		return 'Ripples';
	}

	function defaultProjectSettings(size: number, blank: boolean, seed: string): JsonRecord {
		return {
			version: '3.2', randomSeed: seed, resolution: 1, generatedWidth: size, generatedHeight: size,
			worldSize: defaultWorldSize(size), lloydRelaxationsScale: 0.1, pointPrecision: 2,
			lineStyle: 'Splines', landShape: 'Scattered', regionCount: size <= 1024 ? 12 : size >= 4096 ? 30 : 20,
			coastShadingLevel: 2, oceanWavesLevel: 2, oceanShadingLevel: 1, oceanEffect: 'Ripples', concentricWaveCount: 3,
			drawOceanEffectsInLakes: false, drawRegionColors: !blank, drawRegionBoundaries: !blank, drawRoads: true, drawText: true,
			drawGridOverlay: false, drawGrunge: true, grungeWidth: 720, frayedBorder: false, coastlineWidth: 1,
			oceanColor: rgbaString(DEFAULT_OCEAN), landColor: rgbaString(DEFAULT_LAND), regionBaseColor: rgbaString(DEFAULT_REGION_COLOR),
			coastlineColor: rgbaString(DEFAULT_DARK), coastShadingColor: '59,47,37,90', oceanWavesColor: '245,239,209,130', oceanShadingColor: '40,64,73,90',
			riverColor: '52,92,121,255', roadColor: '73,55,39,230', regionBoundaryColor: '91,70,52,210',
			regionBoundaryStyle: { type: 'Solid', width: 2.7 }, roadStyle: { type: 'Dots', width: 2.7 },
			textColor: '55,47,38,255', boldBackgroundColor: '245,239,209,210',
			titleFont: 'Georgia\t1\t54', regionFont: 'Georgia\t1\t38', mountainRangeFont: 'Georgia\t2\t32', otherMountainsFont: 'Georgia\t2\t24', citiesFont: 'Georgia\t1\t22', riverFont: 'Georgia\t2\t22',
			backgroundRandomSeed: (BigInt(seed) ^ 0x243f6a8885a308d3n).toString(), regionsRandomSeed: (BigInt(seed) ^ 0x13198a2e03707344n).toString(),
			artPack: 'nortantis', nameLocale: 'ru', books: [], __clientBlank: blank, edits: { centerEdits: [], regionEdits: [], textEdits: [], roads: [], rivers: [], regionBoundaryLines: [], hasInitializedRivers: true }
		};
	}

	async function fetchGenerationResources(locale: string, books: unknown): Promise<GenerationResources | null> {
		if (typeof fetch !== 'function') return null;
		try {
			const response = await fetch('/editor/api/assets/generation-resources', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ locale: normalizeNameLocale(locale), books: Array.isArray(books) ? books : [] }) });
			if (!response.ok) return null;
			const value = await response.json() as GenerationResources;
			return value?.ok ? value : null;
		} catch { return null; }
	}

	function normalizeNameLocale(value: unknown): 'ru' | 'en' {
		const locale = String(value || 'ru').trim().toLowerCase().split(/[-_]/, 1)[0];
		return locale === 'ru' ? 'ru' : 'en';
	}

	function defaultWorldSize(size: number): number { return size <= 1024 ? 2500 : size >= 4096 ? 6000 : 4000; }
	function parseProjectJson(text: string): JsonRecord { const parsed = JSON.parse(text); if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid Nortantis project'); return parsed; }
	function extractLong(text: string, key: string): string | null { const match = text.match(new RegExp(`"${key}"\\s*:\\s*(-?\\d+)`)); return match?.[1] || null; }
	function stringLong(value: unknown, fallback: string): string { if (typeof value === 'bigint') return value.toString(); if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value).toString(); if (typeof value === 'string' && /^-?\d+$/.test(value)) return value; return fallback; }
	function randomSignedLong(): string { const bytes = new Uint32Array(2); crypto.getRandomValues(bytes); const value = (BigInt(bytes[0]) << 32n) | BigInt(bytes[1]); return (value >= (1n << 63n) ? value - (1n << 64n) : value).toString(); }
	function decodeBase64Utf8(value: string): string { const binary = atob(value); const bytes = new Uint8Array(binary.length); for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i); return UTF8_DECODER.decode(bytes); }
	async function gzipBase64Utf8(value: string): Promise<string> {
		if (typeof CompressionStream === 'undefined') return encodeBase64Utf8(value);
		const stream = new Blob([UTF8.encode(value)]).stream().pipeThrough(new CompressionStream('gzip'));
		const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
		return encodeBytesBase64(bytes);
	}
	async function gunzipBase64Utf8(value: string): Promise<string> {
		const bytes = decodeBytesBase64(value);
		if (typeof DecompressionStream === 'undefined' || bytes[0] !== 0x1f || bytes[1] !== 0x8b) return UTF8_DECODER.decode(bytes);
		const stream = new Blob([copyToArrayBuffer(bytes)]).stream().pipeThrough(new DecompressionStream('gzip'));
		return UTF8_DECODER.decode(await new Response(stream).arrayBuffer());
	}
	function copyToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
		const copy = new Uint8Array(bytes.byteLength);
		copy.set(bytes);
		return copy.buffer;
	}
	function encodeBytesBase64(bytes: Uint8Array): string { let binary = ''; const chunk = 0x8000; for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk)); return btoa(binary); }
	function decodeBytesBase64(value: string): Uint8Array { const binary = atob(value); const bytes = new Uint8Array(binary.length); for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i); return bytes; }
	function encodeBase64Utf8(value: string): string { const bytes = UTF8.encode(value); let binary = ''; const chunk = 0x8000; for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk)); return btoa(binary); }
	function positiveNumber(value: unknown, fallback: number): number { const number = Number(value); return Number.isFinite(number) && number > 0 ? number : fallback; }
	function positiveInt(value: unknown, fallback: number): number { return Math.max(1, Math.round(positiveNumber(value, fallback))); }
	function clampInt(value: number, min: number, max: number): number { return Math.max(min, Math.min(max, value)); }
	function snapBoundary(value: number, max: number): number { if (Math.abs(value) < 1e-6) return 0; if (Math.abs(value - max) < 1e-6) return max; return Math.max(0, Math.min(max, value)); }
	function onBorder(x: number, y: number, width: number, height: number): boolean { return x <= 1e-5 || y <= 1e-5 || Math.abs(x - width) <= 1e-5 || Math.abs(y - height) <= 1e-5; }
	function averagePolygon(polygon: PointTuple[] | undefined, fallback: Site): Site { if (!polygon?.length) return { ...fallback }; let x = 0, y = 0; for (const point of polygon) { x += point[0]; y += point[1]; } return { x: x / polygon.length, y: y / polygon.length }; }
	function dedupePolygon(polygon: PointTuple[]): PointTuple[] { const result: PointTuple[] = []; for (const point of polygon) { const last = result.at(-1); if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) > 1e-6) result.push(point); } if (result.length > 1 && Math.hypot(result[0][0] - result.at(-1)![0], result[0][1] - result.at(-1)![1]) <= 1e-6) result.pop(); return result; }
	function dedupeKeys(keys: string[]): string[] { const result: string[] = []; for (const key of keys) if (result.at(-1) !== key) result.push(key); if (result.length > 1 && result[0] === result.at(-1)) result.pop(); return result; }
	function parseColor(value: unknown, fallback: Rgba): Rgba { if (Array.isArray(value) && value.length >= 3) return [clamp255(value[0]), clamp255(value[1]), clamp255(value[2]), clamp255(value[3] ?? 255)]; if (typeof value === 'string') { const parts = value.split(',').map(Number); if (parts.length >= 3 && parts.every(Number.isFinite)) return [clamp255(parts[0]), clamp255(parts[1]), clamp255(parts[2]), clamp255(parts[3] ?? 255)]; } return [...fallback] as Rgba; }
	function clamp255(value: unknown): number { return Math.max(0, Math.min(255, Math.round(Number(value) || 0))); }
	function rgbaString(color: Rgba): string { return color.join(','); }
	function rgbaCss(color: Rgba): string { return `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${color[3] / 255})`; }
	function pointString(point: PointTuple): string { return `${point[0]},${point[1]}`; }
	function parsePoint(value: unknown): PointTuple | null { if (Array.isArray(value) && value.length >= 2) { const x = Number(value[0]), y = Number(value[1]); return Number.isFinite(x) && Number.isFinite(y) ? [x,y] : null; } if (typeof value === 'string') { const parts = value.split(',').map(Number); return parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1]) ? [parts[0],parts[1]] : null; } return null; }
	function varyColor(base: Rgba, rand: JavaRandom): Rgba { const shift = () => Math.round((rand.nextDouble() - 0.5) * 34); return [clamp255(base[0] + shift()), clamp255(base[1] + shift()), clamp255(base[2] + shift()), base[3]]; }
	function hashNoise(x: number, y: number, seed: string): number { const s = Number(BigInt(seed) & 0xffffffffn) || 1; const value = Math.sin(x * 127.1 + y * 311.7 + s * 0.000001) * 43758.5453123; return (value - Math.floor(value)) * 2 - 1; }
}
