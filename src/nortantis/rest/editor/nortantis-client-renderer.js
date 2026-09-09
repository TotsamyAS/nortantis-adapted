"use strict";
var NortantisClient;
(function (NortantisClient) {
    function point(x, y) {
        return { x, y };
    }
    NortantisClient.point = point;
    function tupleToPoint(value) {
        return { x: value[0], y: value[1] };
    }
    NortantisClient.tupleToPoint = tupleToPoint;
    function add(a, b) {
        return { x: a.x + b.x, y: a.y + b.y };
    }
    NortantisClient.add = add;
    function subtract(a, b) {
        return { x: a.x - b.x, y: a.y - b.y };
    }
    NortantisClient.subtract = subtract;
    function multiply(a, scalar) {
        return { x: a.x * scalar, y: a.y * scalar };
    }
    NortantisClient.multiply = multiply;
    function distance(a, b) {
        return Math.hypot(a.x - b.x, a.y - b.y);
    }
    NortantisClient.distance = distance;
    function distanceSquared(a, b) {
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        return dx * dx + dy * dy;
    }
    NortantisClient.distanceSquared = distanceSquared;
    function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }
    NortantisClient.clamp = clamp;
    function rectUnion(a, b) {
        if (!a)
            return b ? { ...b } : null;
        if (!b)
            return { ...a };
        const x0 = Math.min(a.x, b.x);
        const y0 = Math.min(a.y, b.y);
        const x1 = Math.max(a.x + a.width, b.x + b.width);
        const y1 = Math.max(a.y + a.height, b.y + b.height);
        return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
    }
    NortantisClient.rectUnion = rectUnion;
    function padRect(rect, padding, maxWidth, maxHeight) {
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
    NortantisClient.padRect = padRect;
    function boundsForPoints(points) {
        if (!points.length)
            return null;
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
    NortantisClient.boundsForPoints = boundsForPoints;
    function flattenPoints(points) {
        const result = [];
        for (const item of points) {
            if (Array.isArray(item))
                result.push(item[0], item[1]);
            else
                result.push(item.x, item.y);
        }
        return result;
    }
    NortantisClient.flattenPoints = flattenPoints;
    function pointToSegmentDistance(p, a, b) {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        if (dx === 0 && dy === 0)
            return distance(p, a);
        const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy), 0, 1);
        return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
    }
    NortantisClient.pointToSegmentDistance = pointToSegmentDistance;
    function projectPointToPreview(projectPoint, metadata, mapWidth, mapHeight) {
        const logicalWidth = Number(metadata?.width || mapWidth || 1);
        const logicalHeight = Number(metadata?.height || mapHeight || 1);
        return {
            x: projectPoint.x * (mapWidth / logicalWidth),
            y: projectPoint.y * (mapHeight / logicalHeight)
        };
    }
    NortantisClient.projectPointToPreview = projectPointToPreview;
    function projectRadiusToPreview(radius, metadata, mapWidth) {
        const logicalWidth = Number(metadata?.width || mapWidth || 1);
        return radius * (mapWidth / logicalWidth);
    }
    NortantisClient.projectRadiusToPreview = projectRadiusToPreview;
    function rgbToHsv(r, g, b) {
        const rf = r / 255;
        const gf = g / 255;
        const bf = b / 255;
        const max = Math.max(rf, gf, bf);
        const min = Math.min(rf, gf, bf);
        const delta = max - min;
        let h = 0;
        if (delta !== 0) {
            if (max === rf)
                h = ((gf - bf) / delta) % 6;
            else if (max === gf)
                h = (bf - rf) / delta + 2;
            else
                h = (rf - gf) / delta + 4;
            h /= 6;
            if (h < 0)
                h += 1;
        }
        const s = max === 0 ? 0 : delta / max;
        return [h, s, max];
    }
    NortantisClient.rgbToHsv = rgbToHsv;
    function hsvToRgb(h, s, v) {
        const normalizedH = ((h % 1) + 1) % 1;
        const i = Math.floor(normalizedH * 6);
        const f = normalizedH * 6 - i;
        const p = v * (1 - s);
        const q = v * (1 - f * s);
        const t = v * (1 - (1 - f) * s);
        let r = 0, g = 0, b = 0;
        switch (i % 6) {
            case 0:
                r = v;
                g = t;
                b = p;
                break;
            case 1:
                r = q;
                g = v;
                b = p;
                break;
            case 2:
                r = p;
                g = v;
                b = t;
                break;
            case 3:
                r = p;
                g = q;
                b = v;
                break;
            case 4:
                r = t;
                g = p;
                b = v;
                break;
            case 5:
                r = v;
                g = p;
                b = q;
                break;
        }
        return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
    }
    NortantisClient.hsvToRgb = hsvToRgb;
})(NortantisClient || (NortantisClient = {}));
var NortantisClient;
(function (NortantisClient) {
    class JavaRandom {
        static multiplier = 0x5deece66dn;
        static addend = 0xbn;
        static mask = (1n << 48n) - 1n;
        seed;
        haveNextNextGaussian = false;
        nextNextGaussian = 0;
        constructor(seed) {
            const value = typeof seed === 'bigint' ? seed : BigInt(String(seed));
            this.seed = (value ^ JavaRandom.multiplier) & JavaRandom.mask;
        }
        next(bits) {
            this.seed = (this.seed * JavaRandom.multiplier + JavaRandom.addend) & JavaRandom.mask;
            return Number(this.seed >> BigInt(48 - bits));
        }
        nextBoolean() {
            return this.next(1) !== 0;
        }
        nextInt(bound) {
            if (bound == null) {
                const value = this.next(32);
                return value >= 0x80000000 ? value - 0x100000000 : value;
            }
            if (!Number.isInteger(bound) || bound <= 0)
                throw new Error('bound must be positive');
            if ((bound & -bound) === bound)
                return Math.floor((bound * this.next(31)) / 0x80000000);
            let bits;
            let value;
            do {
                bits = this.next(31);
                value = bits % bound;
            } while (bits - value + (bound - 1) >= 0x80000000);
            return value;
        }
        nextLong() {
            const high = BigInt(this.next(32));
            const low = BigInt(this.next(32));
            const combined = (high << 32n) + low;
            return combined >= (1n << 63n) ? combined - (1n << 64n) : combined;
        }
        nextFloat() {
            return this.next(24) / 16777216;
        }
        nextDouble() {
            return (this.next(26) * 134217728 + this.next(27)) / 9007199254740992;
        }
        nextDoubleRange(origin, bound) {
            if (!(origin < bound))
                throw new Error('bound must be greater than origin');
            let result = origin + (bound - origin) * this.nextDouble();
            if (result >= bound)
                result = bound - Number.EPSILON * Math.max(1, Math.abs(bound));
            return result;
        }
        nextGaussian() {
            if (this.haveNextNextGaussian) {
                this.haveNextNextGaussian = false;
                return this.nextNextGaussian;
            }
            let v1 = 0;
            let v2 = 0;
            let s = 0;
            do {
                v1 = 2 * this.nextDouble() - 1;
                v2 = 2 * this.nextDouble() - 1;
                s = v1 * v1 + v2 * v2;
            } while (s >= 1 || s === 0);
            const multiplier = Math.sqrt((-2 * Math.log(s)) / s);
            this.nextNextGaussian = v2 * multiplier;
            this.haveNextNextGaussian = true;
            return v1 * multiplier;
        }
    }
    NortantisClient.JavaRandom = JavaRandom;
})(NortantisClient || (NortantisClient = {}));
var NortantisClient;
(function (NortantisClient) {
    const CLIENT_PROJECT_KEY = '__dungeonOverlordClient';
    const CLIENT_PROJECT_VERSION = 1;
    const CLIENT_GENERATION_VERSION = 13;
    const DEFAULT_REGION_COLOR = [201, 174, 119, 255];
    const DEFAULT_LAND = [214, 192, 146, 255];
    const DEFAULT_OCEAN = [132, 155, 153, 255];
    const DEFAULT_DARK = [72, 58, 42, 220];
    const UTF8 = new TextEncoder();
    const UTF8_DECODER = new TextDecoder();
    class ProjectRuntime {
        static async open(projectBase64, projectName = '') {
            const text = decodeBase64Utf8(projectBase64);
            const raw = parseProjectJson(text);
            const extension = raw?.[CLIENT_PROJECT_KEY];
            const locale = normalizeNameLocale(raw.nameLocale);
            const embeddedSeed = extractLong(text, 'randomSeed') || stringLong(raw.randomSeed, '1');
            let embedded = extension?.renderModel;
            if (!embedded && typeof extension?.renderModelGzipBase64 === 'string') {
                try {
                    embedded = JSON.parse(await gunzipBase64Utf8(extension.renderModelGzipBase64));
                }
                catch {
                    embedded = null;
                }
            }
            if (embedded && embedded.ok && embedded.topology?.centers?.length) {
                const model = structuredClone(embedded);
                model.metadata = { ...(model.metadata || {}), projectName, clientNative: true };
                if (!raw.__clientBlank && needsGeneratedFeatureUpgrade(model, locale)) {
                    const resources = await fetchGenerationResources(locale, raw.books);
                    if (generationResourcesUsable(resources, locale))
                        upgradeLegacyGeneratedFeatures(model, embeddedSeed, resources);
                }
                return { raw, model, projectBase64 };
            }
            const resources = raw.__clientBlank ? null : await fetchGenerationResources(locale, raw.books);
            const model = buildRenderModel(raw, projectName, text, resources);
            return { raw, model, projectBase64 };
        }
        static async create(size = 2048, blank = false, projectName = '', options = {}) {
            const normalizedSize = size <= 1024 ? 1024 : size >= 4096 ? 4096 : 2048;
            const seed = randomSignedLong();
            const raw = defaultProjectSettings(normalizedSize, blank, seed);
            raw.nameLocale = normalizeNameLocale(options.locale || raw.nameLocale);
            if (Number.isFinite(Number(options.regionCount)) && Number(options.regionCount) >= 2)
                raw.regionCount = Math.round(Number(options.regionCount));
            const resources = blank ? null : await fetchGenerationResources(raw.nameLocale, raw.books);
            if (!blank && !generationResourcesUsable(resources, raw.nameLocale))
                throw new Error('generationResourcesUnavailable');
            const text = JSON.stringify(raw);
            const model = buildRenderModel(raw, projectName, text, resources);
            raw[CLIENT_PROJECT_KEY] = { version: CLIENT_PROJECT_VERSION };
            const projectBase64 = encodeBase64Utf8(JSON.stringify(raw));
            return { raw, model, projectBase64 };
        }
        static async serialize(rawProject, model) {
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
    NortantisClient.ProjectRuntime = ProjectRuntime;
    function serializeCompatibilityEdits(previous, model) {
        const edits = previous && typeof previous === 'object' ? structuredClone(previous) : {};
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
    function buildRenderModel(raw, projectName, rawText, resources = null) {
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
        const model = {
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
        if (!raw.__clientBlank)
            generateVisualFeatures(model, raw, embeddedSeed, resources);
        return model;
    }
    function generateGraph(count, width, height, seed, lloydScale) {
        const rootRandom = new NortantisClient.JavaRandom(seed);
        const graphRandom = new NortantisClient.JavaRandom(rootRandom.nextLong());
        let sites = Array.from({ length: count }, () => ({ x: graphRandom.nextDouble() * width, y: graphRandom.nextDouble() * height }));
        let cells = voronoiCells(sites, width, height);
        if (lloydScale > 0) {
            sites = sites.map((site, index) => averagePolygon(cells[index], site));
            cells = voronoiCells(sites, width, height);
        }
        return graphFromCells(sites, cells, width, height, graphRandom);
    }
    function voronoiCells(sites, width, height) {
        const areaPerSite = (width * height) / Math.max(1, sites.length);
        const bucketSize = Math.max(8, Math.sqrt(areaPerSite) * 1.65);
        const cols = Math.max(1, Math.ceil(width / bucketSize));
        const rows = Math.max(1, Math.ceil(height / bucketSize));
        const buckets = Array.from({ length: cols * rows }, () => []);
        for (let index = 0; index < sites.length; index++) {
            const site = sites[index];
            const bx = clampInt(Math.floor(site.x / bucketSize), 0, cols - 1);
            const by = clampInt(Math.floor(site.y / bucketSize), 0, rows - 1);
            buckets[by * cols + bx].push(index);
        }
        const result = new Array(sites.length);
        for (let index = 0; index < sites.length; index++) {
            const site = sites[index];
            const bx = clampInt(Math.floor(site.x / bucketSize), 0, cols - 1);
            const by = clampInt(Math.floor(site.y / bucketSize), 0, rows - 1);
            const candidates = [];
            for (let ring = 0; ring <= 6 && candidates.length < 56; ring++) {
                const minX = Math.max(0, bx - ring), maxX = Math.min(cols - 1, bx + ring);
                const minY = Math.max(0, by - ring), maxY = Math.min(rows - 1, by + ring);
                for (let y = minY; y <= maxY; y++)
                    for (let x = minX; x <= maxX; x++) {
                        if (ring > 0 && x > minX && x < maxX && y > minY && y < maxY)
                            continue;
                        for (const other of buckets[y * cols + x]) {
                            if (other === index)
                                continue;
                            const dx = sites[other].x - site.x, dy = sites[other].y - site.y;
                            candidates.push({ index: other, d2: dx * dx + dy * dy });
                        }
                    }
            }
            candidates.sort((a, b) => a.d2 - b.d2);
            let polygon = [[0, 0], [width, 0], [width, height], [0, height]];
            for (const candidate of candidates.slice(0, 64)) {
                const other = sites[candidate.index];
                const nx = other.x - site.x, ny = other.y - site.y;
                const c = (other.x * other.x + other.y * other.y - site.x * site.x - site.y * site.y) / 2;
                polygon = clipHalfPlane(polygon, nx, ny, c);
                if (polygon.length < 3)
                    break;
            }
            result[index] = dedupePolygon(polygon);
        }
        return result;
    }
    function clipHalfPlane(polygon, nx, ny, c) {
        if (!polygon.length)
            return polygon;
        const output = [];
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
            if (currentInside)
                output.push(current);
            previous = current;
            previousValue = currentValue;
            previousInside = currentInside;
        }
        return output;
    }
    function graphFromCells(sites, cells, width, height, rand) {
        const corners = new Map();
        const cellCornerKeys = new Array(cells.length);
        let cornerId = 0;
        for (let centerIndex = 0; centerIndex < cells.length; centerIndex++) {
            const keys = [];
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
            if (corner.border || !corner.touches.size)
                continue;
            let x = 0, y = 0;
            for (const centerIndex of corner.touches) {
                x += sites[centerIndex].x;
                y += sites[centerIndex].y;
            }
            corner.x = x / corner.touches.size;
            corner.y = y / corner.touches.size;
        }
        const edgeMap = new Map();
        const centers = [];
        for (let centerIndex = 0; centerIndex < sites.length; centerIndex++) {
            const keys = cellCornerKeys[centerIndex];
            const polygon = keys.map(key => corners.get(key)).filter(Boolean).map(c => [c.x, c.y]);
            const centerPoint = averagePolygon(polygon, sites[centerIndex]);
            centers.push({ index: centerIndex, x: centerPoint.x, y: centerPoint.y, isWater: false, isLake: false,
                isBorder: polygon.some(point => onBorder(point[0], point[1], width, height)), regionId: null, neighbors: [], pieces: [], polygon });
            for (let pointIndex = 0; pointIndex < keys.length; pointIndex++) {
                const a = corners.get(keys[pointIndex]);
                const b = corners.get(keys[(pointIndex + 1) % keys.length]);
                if (!a || !b || a.id === b.id)
                    continue;
                const min = Math.min(a.id, b.id), max = Math.max(a.id, b.id);
                const edgeKey = `${min}:${max}`;
                const existing = edgeMap.get(edgeKey);
                if (existing) {
                    if (existing.d0 !== centerIndex && existing.d1 == null)
                        existing.d1 = centerIndex;
                }
                else
                    edgeMap.set(edgeKey, { index: edgeMap.size, v0: a.id <= b.id ? a : b, v1: a.id <= b.id ? b : a, d0: centerIndex, d1: null });
            }
        }
        const edges = [];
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
            center.pieces = center.polygon?.map((point, index) => ({ edgeIndex: -1, points: [[center.x, center.y], point, center.polygon[(index + 1) % center.polygon.length]] })) || [];
        }
        return { centers, edges };
    }
    function noisyEdgePoints(a, b, rand, width, height) {
        if (a.border && b.border && (Math.abs(a.x - b.x) < 1e-6 || Math.abs(a.y - b.y) < 1e-6))
            return [[a.x, a.y], [b.x, b.y]];
        const dx = b.x - a.x, dy = b.y - a.y;
        const length = Math.hypot(dx, dy);
        if (length < 10)
            return [[a.x, a.y], [b.x, b.y]];
        const nx = -dy / length, ny = dx / length;
        const jitter = Math.min(length * 0.08, Math.min(width, height) / 800);
        const j1 = (rand.nextDouble() - 0.5) * 2 * jitter;
        const j2 = (rand.nextDouble() - 0.5) * 2 * jitter;
        return [[a.x, a.y], [a.x + dx / 3 + nx * j1, a.y + dy / 3 + ny * j1], [a.x + dx * 2 / 3 + nx * j2, a.y + dy * 2 / 3 + ny * j2], [b.x, b.y]];
    }
    function stateFromCenterEdits(edits) {
        return edits.map(edit => ({ isWater: edit?.isWater === true, isLake: edit?.isLake === true, regionId: edit?.regionId == null ? null : Number(edit.regionId) }));
    }
    function generateTerrainState(centers, raw, seed) {
        const blank = raw.__clientBlank === true;
        if (blank)
            return centers.map(() => ({ isWater: true, isLake: false, regionId: null }));
        const width = Math.max(...centers.map(center => center.x), 1);
        const height = Math.max(...centers.map(center => center.y), 1);
        const rand = new NortantisClient.JavaRandom(BigInt(seed) ^ 0x6a09e667f3bcc909n);
        const blobCount = 4 + rand.nextInt(4);
        const blobs = Array.from({ length: blobCount }, () => ({
            x: width * (0.18 + rand.nextDouble() * 0.64), y: height * (0.18 + rand.nextDouble() * 0.64),
            rx: width * (0.13 + rand.nextDouble() * 0.17), ry: height * (0.13 + rand.nextDouble() * 0.17), weight: 0.78 + rand.nextDouble() * 0.5
        }));
        const land = new Set();
        for (const center of centers) {
            // Nortantis forces ocean around the generated graph. Keep a deterministic
            // ocean frame so continents never look clipped by the image bounds.
            const edgeDistance = Math.min(center.x / width, center.y / height, (width - center.x) / width, (height - center.y) / height);
            if (edgeDistance < 0.065)
                continue;
            let field = -0.72;
            for (const blob of blobs) {
                const dx = (center.x - blob.x) / blob.rx, dy = (center.y - blob.y) / blob.ry;
                field = Math.max(field, blob.weight - Math.sqrt(dx * dx + dy * dy));
            }
            const coastNoise = hashNoise(center.x / width, center.y / height, seed);
            const edgeFalloff = Math.min(1, Math.max(0, (edgeDistance - 0.065) / 0.08));
            if (field + coastNoise * 0.2 + (edgeFalloff - 1) * 0.55 > 0)
                land.add(center.index);
        }
        const requestedRegionCount = Math.max(1, Math.min(80, positiveInt(raw.regionCount, Math.max(4, Math.round(centers.length / 250)))));
        const regionCount = Math.min(requestedRegionCount, Math.max(1, land.size));
        const regionSeeds = chooseRegionSeeds(centers, land, regionCount, rand);
        const assignments = assignRegionsByGraph(centers, land, regionSeeds);
        return centers.map(center => land.has(center.index)
            ? { isWater: false, isLake: false, regionId: assignments.get(center.index) ?? 0 }
            : { isWater: true, isLake: false, regionId: null });
    }
    function chooseRegionSeeds(centers, land, count, rand) {
        const ids = [...land];
        if (!ids.length)
            return [];
        const selected = [ids[rand.nextInt(ids.length)]];
        const selectedSet = new Set(selected);
        while (selected.length < count && selected.length < ids.length) {
            let best = -1, bestDistance = -1;
            for (const candidate of ids) {
                if (selectedSet.has(candidate))
                    continue;
                const c = centers[candidate];
                let minDistance = Number.POSITIVE_INFINITY;
                for (const current of selected) {
                    const s = centers[current];
                    minDistance = Math.min(minDistance, (c.x - s.x) ** 2 + (c.y - s.y) ** 2);
                }
                // Tiny deterministic jitter prevents grid ordering from biasing ties.
                const score = minDistance * (0.9995 + rand.nextDouble() * 0.001);
                if (score > bestDistance) {
                    bestDistance = score;
                    best = candidate;
                }
            }
            if (best < 0)
                break;
            selected.push(best);
            selectedSet.add(best);
        }
        return selected;
    }
    function assignRegionsByGraph(centers, land, seeds) {
        const result = new Map();
        const queue = seeds.map((id, region) => ({ id, region }));
        for (const item of queue)
            result.set(item.id, item.region);
        let cursor = 0;
        while (cursor < queue.length) {
            const current = queue[cursor++];
            for (const neighbor of centers[current.id].neighbors) {
                if (!land.has(neighbor) || result.has(neighbor))
                    continue;
                result.set(neighbor, current.region);
                queue.push({ id: neighbor, region: current.region });
            }
        }
        // Islands can be disconnected from every seed. Nortantis still allows one
        // country to own several islands, so assign leftovers to nearest seed rather
        // than inventing extra regions. This preserves requested country count.
        for (const id of land) {
            if (result.has(id))
                continue;
            const center = centers[id];
            let bestRegion = 0, bestDistance = Number.POSITIVE_INFINITY;
            for (let region = 0; region < seeds.length; region++) {
                const seed = centers[seeds[region]];
                const distance = (center.x - seed.x) ** 2 + (center.y - seed.y) ** 2;
                if (distance < bestDistance) {
                    bestDistance = distance;
                    bestRegion = region;
                }
            }
            result.set(id, bestRegion);
        }
        return result;
    }
    function buildRegions(centers, edits, raw, seed) {
        const ids = [...new Set(centers.map(center => center.regionId).filter((id) => id != null))].sort((a, b) => a - b);
        const editColors = new Map();
        for (const edit of edits)
            if (Number.isInteger(Number(edit?.regionId)))
                editColors.set(Number(edit.regionId), parseColor(edit.color, DEFAULT_REGION_COLOR));
        const base = parseColor(raw.regionBaseColor, DEFAULT_REGION_COLOR);
        const rand = new NortantisClient.JavaRandom(extractLong(JSON.stringify(raw), 'regionsRandomSeed') || (BigInt(seed) ^ 0x510e527fade682d1n).toString());
        return ids.map(id => ({ id, color: editColors.get(id) || varyColor(base, rand) }));
    }
    function refreshEdgeFlags(edges, centers) {
        for (const edge of edges) {
            const a = edge.d0 == null ? null : centers[edge.d0];
            const b = edge.d1 == null ? null : centers[edge.d1];
            edge.coast = Boolean(a && b && a.isWater !== b.isWater && !(a.isLake || b.isLake));
            edge.lakeShore = Boolean(a && b && a.isWater !== b.isWater && (a.isLake || b.isLake));
            edge.regionBoundary = Boolean(a && b && !a.isWater && !b.isWater && a.regionId != null && b.regionId != null && a.regionId !== b.regionId);
        }
    }
    function renderSettings(raw, mapWidth, mapHeight, interiorWidth, interiorHeight, borderPadding, seed) {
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
            frayedBorderColor: parseColor(raw.frayedBorderColor, [0, 0, 0, 0]),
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
    function generateVisualFeatures(model, raw, seed, resources) {
        const centers = model.topology.centers;
        const land = centers.filter(center => !center.isWater);
        if (!land.length)
            return;
        const random = new NortantisClient.JavaRandom(BigInt(seed) ^ 0x3c6ef372fe94f82bn);
        const distances = distanceFromWater(centers);
        const averageSpacing = averageNeighborSpacing(centers);
        const occupied = new Set();
        const mountains = [];
        const hills = [];
        const trees = [];
        const reliefCandidates = land.slice().sort((a, b) => {
            const aScore = distances[a.index] * 2 + generatedNoise(a, seed, 17);
            const bScore = distances[b.index] * 2 + generatedNoise(b, seed, 17);
            return bScore - aScore || a.index - b.index;
        });
        const mountainTarget = Math.max(6, Math.min(72, Math.round(land.length / 95)));
        for (const center of reliefCandidates) {
            if (mountains.length >= mountainTarget)
                break;
            if (distances[center.index] < 3 || generatedNoise(center, seed, 23) < 0.12)
                continue;
            if (center.neighbors.some(id => occupied.has(id)))
                continue;
            mountains.push(center);
            occupied.add(center.index);
        }
        const hillTarget = Math.max(4, Math.min(60, Math.round(land.length / 150)));
        for (const center of reliefCandidates.slice().reverse()) {
            if (hills.length >= hillTarget)
                break;
            if (distances[center.index] < 2 || occupied.has(center.index) || generatedNoise(center, seed, 31) < 0.35)
                continue;
            if (center.neighbors.some(id => occupied.has(id)))
                continue;
            hills.push(center);
            occupied.add(center.index);
        }
        const treeTarget = Math.max(20, Math.min(360, Math.round(land.length * 0.095)));
        for (const center of land) {
            if (trees.length >= treeTarget)
                break;
            if (occupied.has(center.index) || distances[center.index] < 1)
                continue;
            const moisture = generatedNoise(center, seed, 47) + Math.min(0.4, 1 / Math.max(1, distances[center.index]));
            if (moisture < 0.42)
                continue;
            trees.push(center);
            occupied.add(center.index);
        }
        const cities = chooseCities(model, distances, seed);
        for (const center of cities)
            occupied.add(center.index);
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
        ].filter((icon) => Boolean(icon));
        if (!model.rivers.length)
            model.rivers = generateRivers(model, mountains, distances, seed);
        if (!model.roads.length)
            model.roads = generateRoads(model, cities);
        if (!model.texts.length && model.settings.drawText)
            model.texts = generateTexts(model, cities, mountains, random, resources?.names || null);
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
    function generationResourcesUsable(resources, locale) {
        if (!resources?.ok)
            return false;
        if (!(resources.icons?.mountains?.length > 0) || !(resources.icons?.trees?.length > 0) || !(resources.icons?.cities?.length > 0))
            return false;
        const names = resources.names;
        if (!names || !names.placeNames?.length)
            return false;
        if (normalizeNameLocale(locale) === 'ru') {
            if (names.locale !== 'ru' || !names.regionNames?.length)
                return false;
            const sample = [...names.placeNames.slice(0, 80), ...names.regionNames.slice(0, 80)].join(' ');
            if (!/[А-Яа-яЁё]/u.test(sample))
                return false;
        }
        return true;
    }
    function needsGeneratedFeatureUpgrade(model, locale) {
        if (model.icons.some(icon => Boolean(icon.proceduralKind)))
            return true;
        const generatedCount = Math.max(0, Math.min(model.texts.length, Number(model.metadata.generatedTextCount || 0)));
        if (generatedCount > 0) {
            if (Number(model.metadata.clientGenerationVersion || 0) < CLIENT_GENERATION_VERSION)
                return true;
            if (normalizeNameLocale(model.metadata.generationLocale) !== normalizeNameLocale(locale))
                return true;
            if (normalizeNameLocale(locale) === 'ru' && model.texts.slice(0, generatedCount).some(text => /[A-Za-z]{3,}/.test(text.text)))
                return true;
            if (model.texts.slice(0, generatedCount).some(text => !text.generated))
                return true;
        }
        return false;
    }
    function upgradeLegacyGeneratedFeatures(model, seed, resources) {
        const centers = model.topology.centers;
        const nearestCenter = (x, y) => {
            let best = null;
            let bestDistance = Number.POSITIVE_INFINITY;
            for (const center of centers) {
                const distance = Math.hypot(center.x - x, center.y - y);
                if (distance < bestDistance) {
                    best = center;
                    bestDistance = distance;
                }
            }
            return best;
        };
        model.icons = model.icons.map((icon, index) => {
            if (!icon.proceduralKind)
                return icon;
            const kind = icon.proceduralKind;
            const type = kind === 'tree' ? 'trees' : kind === 'city' ? 'cities' : kind === 'dune' ? 'sand' : 'mountains';
            let assets = generationAssets(resources, type);
            if (kind === 'hill')
                assets = generationAssets(resources, type, /hill/i).concat(assets);
            else if (kind === 'mountain')
                assets = generationAssets(resources, type, /mountain|peak|volcano/i).concat(assets);
            const center = nearestCenter(icon.centerX, icon.centerY);
            const asset = center ? chooseGenerationAsset(assets, index, center, seed) : assets[index % Math.max(1, assets.length)] || null;
            if (!asset?.imageBase64)
                return icon;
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
            const random = new NortantisClient.JavaRandom(BigInt(seed) ^ 0x3c6ef372fe94f82bn);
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
    function uniqueCentersForIcons(model, type, nearestCenter) {
        const result = [];
        const seen = new Set();
        for (const icon of model.icons) {
            if (icon.type !== type)
                continue;
            const center = nearestCenter(icon.centerX, icon.centerY);
            if (!center || seen.has(center.index))
                continue;
            seen.add(center.index);
            result.push(center);
        }
        return result;
    }
    function distanceFromWater(centers) {
        const result = new Int32Array(centers.length);
        result.fill(-1);
        const queue = [];
        for (const center of centers)
            if (center.isWater) {
                result[center.index] = 0;
                queue.push(center.index);
            }
        let cursor = 0;
        while (cursor < queue.length) {
            const id = queue[cursor++];
            for (const neighbor of centers[id].neighbors) {
                if (result[neighbor] >= 0)
                    continue;
                result[neighbor] = result[id] + 1;
                queue.push(neighbor);
            }
        }
        return result;
    }
    function averageNeighborSpacing(centers) {
        let total = 0, count = 0;
        for (const center of centers) {
            for (const neighborId of center.neighbors) {
                if (neighborId <= center.index)
                    continue;
                const neighbor = centers[neighborId];
                if (!neighbor)
                    continue;
                total += Math.hypot(center.x - neighbor.x, center.y - neighbor.y);
                if (++count >= 800)
                    return total / count;
            }
        }
        return count ? total / count : 28;
    }
    function generatedNoise(center, seed, salt) {
        return (hashNoise(center.x * 0.0017 + salt * 0.013, center.y * 0.0019 - salt * 0.017, (BigInt(seed) ^ BigInt(salt * 104729)).toString()) + 1) / 2;
    }
    function generationAssets(resources, type, preferred) {
        const assets = resources?.icons?.[type] || [];
        if (!preferred)
            return assets;
        return assets.filter(asset => preferred.test(`${asset.group} ${asset.name}`));
    }
    function chooseGenerationAsset(assets, index, center, seed) {
        if (!assets.length)
            return null;
        const offset = Math.abs(Math.trunc(generatedNoise(center, seed, 101 + index % 17) * 100000));
        return assets[(index + offset) % assets.length] || null;
    }
    function assetIcon(center, size, asset, artPack = 'nortantis') {
        if (!asset?.imageBase64)
            return null;
        return { type: asset.type, artPack, groupId: asset.group, iconName: asset.name,
            x: center.x - size / 2, y: center.y - size / 2, centerX: center.x, centerY: center.y, width: size, height: size,
            imageBase64: asset.imageBase64, contentMaskBase64: '', shadingMaskBase64: '' };
    }
    function chooseCities(model, distances, seed) {
        const byRegion = new Map();
        for (const center of model.topology.centers) {
            if (center.isWater || center.regionId == null)
                continue;
            let list = byRegion.get(center.regionId);
            if (!list) {
                list = [];
                byRegion.set(center.regionId, list);
            }
            list.push(center);
        }
        const cities = [];
        const spacing = averageNeighborSpacing(model.topology.centers);
        for (const [regionId, members] of [...byRegion].sort((a, b) => a[0] - b[0])) {
            let x = 0, y = 0;
            for (const center of members) {
                x += center.x;
                y += center.y;
            }
            x /= members.length;
            y /= members.length;
            let best = members[0], bestScore = Number.POSITIVE_INFINITY;
            for (const center of members) {
                const centroid = Math.hypot(center.x - x, center.y - y);
                const coastPreference = Math.abs(Math.max(1, distances[center.index]) - 2) * spacing * 0.35;
                const jitter = generatedNoise(center, seed, 71 + regionId) * 6;
                const score = centroid + coastPreference + jitter;
                if (score < bestScore) {
                    best = center;
                    bestScore = score;
                }
            }
            cities.push(best);
        }
        return cities;
    }
    function generateRivers(model, mountains, distances, seed) {
        const centers = model.topology.centers;
        const starts = mountains.slice().sort((a, b) => distances[b.index] - distances[a.index]);
        const target = Math.max(2, Math.min(18, Math.round(Math.sqrt(centers.filter(center => !center.isWater).length) / 5)));
        const rivers = [];
        const usedStarts = new Set();
        for (const start of starts) {
            if (rivers.length >= target)
                break;
            if (distances[start.index] < 3 || usedStarts.has(start.index))
                continue;
            const path = [start];
            const visited = new Set([start.index]);
            let current = start;
            for (let step = 0; step < 80 && !current.isWater; step++) {
                const candidates = current.neighbors.map(id => centers[id]).filter(Boolean).filter(center => !visited.has(center.index));
                if (!candidates.length)
                    break;
                candidates.sort((a, b) => {
                    const ad = distances[a.index] < 0 ? 9999 : distances[a.index];
                    const bd = distances[b.index] < 0 ? 9999 : distances[b.index];
                    return ad - bd || generatedNoise(a, seed, 83 + step) - generatedNoise(b, seed, 83 + step);
                });
                const next = candidates.find(candidate => candidate.isWater || distances[candidate.index] < distances[current.index]);
                if (!next)
                    break;
                path.push(next);
                visited.add(next.index);
                current = next;
                if (current.isWater)
                    break;
            }
            if (path.length < 4 || !path[path.length - 1].isWater)
                continue;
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
    function generateRoads(model, cities) {
        if (cities.length < 2)
            return [];
        const roads = [];
        const connected = [cities[0]];
        for (const city of cities.slice(1)) {
            let nearest = connected[0], best = Number.POSITIVE_INFINITY;
            for (const candidate of connected) {
                const distance = Math.hypot(city.x - candidate.x, city.y - candidate.y);
                if (distance < best) {
                    best = distance;
                    nearest = candidate;
                }
            }
            const ids = shortestLandPath(model.topology.centers, city.index, nearest.index);
            if (ids.length >= 2)
                roads.push({ points: simplifyCenterPath(ids.map(id => [model.topology.centers[id].x, model.topology.centers[id].y])) });
            connected.push(city);
        }
        return roads;
    }
    function shortestLandPath(centers, start, target) {
        const parent = new Int32Array(centers.length);
        parent.fill(-2);
        parent[start] = -1;
        const queue = [start];
        let cursor = 0;
        while (cursor < queue.length) {
            const id = queue[cursor++];
            if (id === target)
                break;
            for (const neighbor of centers[id].neighbors) {
                if (parent[neighbor] !== -2 || centers[neighbor].isWater)
                    continue;
                parent[neighbor] = id;
                queue.push(neighbor);
            }
        }
        if (parent[target] === -2)
            return [];
        const result = [];
        for (let id = target; id >= 0; id = parent[id])
            result.push(id);
        return result.reverse();
    }
    function simplifyCenterPath(points) {
        if (points.length <= 3)
            return points;
        const result = [points[0]];
        for (let index = 2; index < points.length; index += 2)
            result.push(points[index]);
        if (result[result.length - 1] !== points[points.length - 1])
            result.push(points[points.length - 1]);
        return result;
    }
    class NGramNameGenerator {
        random;
        transitions = new Map();
        corpus = new Set();
        averageLength;
        constructor(random, names) {
            this.random = random;
            const clean = names.map(name => name.trim()).filter(Boolean);
            this.averageLength = clean.length ? clean.reduce((sum, name) => sum + [...name].length, 0) / clean.length : 8;
            for (const original of clean) {
                const name = capitalizeWords(original);
                this.corpus.add(name.toLocaleLowerCase());
                const padded = `^^${name}$`;
                for (let index = 0; index + 2 < padded.length; index++) {
                    const key = padded.slice(index, index + 2);
                    let values = this.transitions.get(key);
                    if (!values) {
                        values = [];
                        this.transitions.set(key, values);
                    }
                    values.push(padded[index + 2]);
                }
            }
        }
        generate() {
            if (!this.transitions.size)
                return null;
            const minLength = Math.max(3, Math.floor(this.averageLength * 0.48));
            const maxLength = Math.max(minLength + 2, Math.ceil(this.averageLength * 1.7) + 4);
            for (let attempt = 0; attempt < 80; attempt++) {
                let key = '^^';
                let value = '';
                for (let step = 0; step < maxLength + 6; step++) {
                    const nextValues = this.transitions.get(key);
                    if (!nextValues?.length)
                        break;
                    const next = nextValues[this.random.nextInt(nextValues.length)];
                    if (next === '$')
                        break;
                    value += next;
                    key = `${key[1]}${next}`;
                }
                value = capitalizeWords(value.trim());
                const length = [...value].length;
                if (length < minLength || length > maxLength || this.corpus.has(value.toLocaleLowerCase()))
                    continue;
                if (value.split(/\s+/u).some(word => [...word].length > Math.max(14, this.averageLength * 1.9)))
                    continue;
                return value;
            }
            return null;
        }
    }
    class ClientNameCreator {
        random;
        pack;
        place;
        person;
        region;
        used = new Set();
        fallbackIndex = 0;
        constructor(random, pack) {
            this.random = random;
            this.pack = pack;
            const placeNames = pack?.placeNames?.length ? pack.placeNames : [];
            const personNames = pack?.personNames?.length ? pack.personNames : placeNames;
            const regionNames = pack?.regionNames?.length ? pack.regionNames : placeNames;
            this.place = new NGramNameGenerator(random, placeNames);
            this.person = new NGramNameGenerator(random, personNames);
            this.region = new NGramNameGenerator(random, regionNames);
        }
        create(kind) {
            for (let attempt = 0; attempt < 60; attempt++) {
                // Java NameCreator uses the place-name generator for cities, mountain ranges and rivers.
                const proper = kind === 'region' ? this.region.generate() : this.place.generate();
                if (!proper)
                    break;
                if (kind === 'region' && this.pack?.regionDisallowedSuffixes?.some(suffix => suffix && proper.toLocaleLowerCase().endsWith(suffix.toLocaleLowerCase())))
                    continue;
                const candidate = this.decorate(kind, proper);
                const key = candidate.toLocaleLowerCase();
                if (this.used.has(key))
                    continue;
                this.used.add(key);
                return candidate;
            }
            const locale = this.pack?.locale || 'ru';
            const index = ++this.fallbackIndex;
            const fallback = locale === 'ru'
                ? (kind === 'region' ? `Земля ${index}` : kind === 'city' ? `Город ${index}` : kind === 'mountain' ? `Горы ${index}` : `Река ${index}`)
                : (kind === 'region' ? `Land ${index}` : kind === 'city' ? `City ${index}` : kind === 'mountain' ? `Mountains ${index}` : `River ${index}`);
            this.used.add(fallback.toLocaleLowerCase());
            return fallback;
        }
        decorate(kind, proper) {
            const ru = (this.pack?.locale || 'ru') === 'ru';
            if (kind === 'city')
                return proper;
            if (kind === 'region') {
                if (!ru)
                    return proper;
                return weighted(this.random, [[0.16, `Королевство ${proper}`], [0.05, `Империя ${proper}`], [0.79, proper]]);
            }
            if (kind === 'mountain')
                return ru ? weighted(this.random, [[0.55, `Хребет ${proper}`], [0.45, `${proper} хребет`]]) : `${proper} Range`;
            return ru ? weighted(this.random, [[0.75, `Река ${proper}`], [0.25, proper]]) : weighted(this.random, [[0.75, `${proper} River`], [0.25, proper]]);
        }
    }
    function weighted(random, options) {
        const value = random.nextDouble();
        let cursor = 0;
        for (const [weight, result] of options) {
            cursor += weight;
            if (value <= cursor)
                return result;
        }
        return options[options.length - 1][1];
    }
    function capitalizeWords(value) {
        return value.replace(/(^|[\s\-'])\p{L}/gu, part => part.toLocaleUpperCase());
    }
    function generateTexts(model, cities, mountains, random, names) {
        const texts = [];
        const boxes = [];
        const creator = new ClientNameCreator(random, names);
        const byRegion = new Map();
        for (const center of model.topology.centers) {
            if (center.isWater || center.regionId == null)
                continue;
            let list = byRegion.get(center.regionId);
            if (!list) {
                list = [];
                byRegion.set(center.regionId, list);
            }
            list.push(center);
        }
        const spacing = averageNeighborSpacing(model.topology.centers);
        const orderedRegions = [...byRegion].sort((a, b) => a[0] - b[0]);
        // Regions have placement priority. This mirrors Nortantis' collision-first text layout:
        // never accept a label if it intersects a label that has already been accepted.
        for (const [, members] of orderedRegions) {
            let cx = 0, cy = 0;
            for (const center of members) {
                cx += center.x;
                cy += center.y;
            }
            cx /= members.length;
            cy /= members.length;
            const candidates = members.slice().sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy)).slice(0, 80);
            let placed = false;
            for (let nameAttempt = 0; nameAttempt < 10 && !placed; nameAttempt++) {
                const name = creator.create('region');
                for (const candidate of candidates) {
                    if (tryAddGeneratedText(texts, boxes, model, name, 'Region', candidate.x, candidate.y)) {
                        placed = true;
                        break;
                    }
                }
            }
        }
        for (const [regionId] of orderedRegions) {
            const city = cities.find(candidate => candidate.regionId === regionId);
            if (!city)
                continue;
            const name = creator.create('city');
            for (const [dx, dy] of [[0, spacing * 0.82], [0, -spacing * 0.82], [spacing, 0], [-spacing, 0]])
                if (tryAddGeneratedText(texts, boxes, model, name, 'City', city.x + dx, city.y + dy))
                    break;
        }
        for (let index = 0; index < mountains.length; index += Math.max(5, Math.round(mountains.length / 6))) {
            const mountain = mountains[index];
            const name = creator.create('mountain');
            for (const [dx, dy] of [[0, -spacing * 0.95], [spacing * 0.75, -spacing * 0.55], [-spacing * 0.75, -spacing * 0.55]])
                if (tryAddGeneratedText(texts, boxes, model, name, 'Mountain_range', mountain.x + dx, mountain.y + dy))
                    break;
        }
        for (const river of model.rivers.slice(0, 10)) {
            const node = river.nodes[Math.floor(river.nodes.length / 2)];
            if (!node)
                continue;
            const name = creator.create('river');
            for (const [dx, dy] of [[0, 0], [0, spacing * 0.68], [0, -spacing * 0.68]])
                if (tryAddGeneratedText(texts, boxes, model, name, 'River', node.x + dx, node.y + dy))
                    break;
        }
        return texts;
    }
    function tryAddGeneratedText(texts, boxes, model, text, textType, x, y) {
        const box = generatedLabelBox(model, text, textType, x, y);
        if (box.left < 8 || box.top < 8 || box.right > model.settings.interiorWidth - 8 || box.bottom > model.settings.interiorHeight - 8)
            return false;
        const margin = Math.max(6, (model.settings.textStyles[textType]?.size || 22) * model.settings.constants.sizeMultiplier * 0.2);
        if (boxes.some(other => !(box.right + margin <= other.left || box.left - margin >= other.right || box.bottom + margin <= other.top || box.top - margin >= other.bottom)))
            return false;
        boxes.push(box);
        texts.push(textModel(texts.length, text, textType, x, y));
        return true;
    }
    function generatedLabelBox(model, text, textType, x, y) {
        const style = model.settings.textStyles[textType] || model.settings.textStyles.Other_mountains;
        const size = Math.max(8, (style?.size || 22) * model.settings.constants.sizeMultiplier);
        // Deliberately conservative to guarantee no visual overlap across browser font metrics.
        const glyphWidth = style?.italic ? 0.69 : style?.weight >= 700 ? 0.68 : 0.65;
        const width = Math.max(size, [...text].reduce((sum, char) => sum + (char === ' ' ? size * 0.38 : size * glyphWidth), 0));
        const height = size * 1.45;
        return { left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2 };
    }
    function textModel(index, text, textType, x, y) {
        return { index, text, textType, generated: true, x, y, angle: 0, curvature: 0, spacing: 0, backgroundFade: 0, colorOverride: null, boldBackgroundColorOverride: null };
    }
    function parseRoads(input) {
        if (!Array.isArray(input))
            return [];
        return input.map(road => ({ points: Array.isArray(road?.path) ? road.path.map(parsePoint).filter((point) => Boolean(point)) : [] }))
            .filter(road => road.points.length >= 2);
    }
    function parseRivers(input) {
        if (!Array.isArray(input))
            return [];
        return input.map(river => ({ nodes: Array.isArray(river?.nodes) ? river.nodes.map((node) => {
                const point = parsePoint(node?.loc) || [0, 0];
                return { x: point[0], y: point[1], widthLevelToNext: Number(node?.widthToNext || 0), seedToNext: String(node?.seedToNext || '0'), edgeIndexToNext: Number(node?.edgeIndexToNext ?? -1) };
            }) : [] })).filter(river => river.nodes.length > 1);
    }
    function parseTexts(input) {
        if (!Array.isArray(input))
            return [];
        return input.map((text, index) => ({ index, text: String(text?.text || ''), textType: String(text?.type || 'Other mountains').replaceAll(' ', '_'), generated: Boolean(text?.generated),
            x: Number(text?.locationX || 0), y: Number(text?.locationY || 0), angle: Number(text?.angle || 0), curvature: Number(text?.curvature || 0),
            spacing: Number(text?.spacing || 0), backgroundFade: Number(text?.backgroundFade || 0), colorOverride: text?.colorOverride ? parseColor(text.colorOverride, DEFAULT_DARK) : null,
            boldBackgroundColorOverride: text?.boldBackgroundColorOverride ? parseColor(text.boldBackgroundColorOverride, [255, 255, 255, 220]) : null }));
    }
    function emptyImages() {
        return { land: null, landBase: null, landColoredBeforeIcons: null, ocean: null, mapBeforeText: null, textBackground: null, grunge: null, frayedBorderBlur: null, frayedBorderMask: null };
    }
    function textStyles(raw) {
        const style = (font, size, weight, italic, boldBackground) => {
            const parsed = parseFont(font, size, weight, italic);
            return { ...parsed, boldBackground, color: rgbaCss(parseColor(raw.textColor, [55, 47, 38, 255])), boldBackgroundColor: rgbaCss(parseColor(raw.boldBackgroundColor, [245, 239, 209, 210])) };
        };
        return {
            Title: style(raw.titleFont, 54, 700, false, true), Region: style(raw.regionFont, 38, 700, false, true),
            Mountain_range: style(raw.mountainRangeFont, 32, 400, true, false), Other_mountains: style(raw.otherMountainsFont, 24, 400, true, false),
            City: style(raw.citiesFont, 22, 700, false, false), Lake: style(raw.riverFont, 22, 400, true, false), River: style(raw.riverFont, 22, 400, true, false)
        };
    }
    function parseFont(value, fallbackSize, fallbackWeight, fallbackItalic) {
        const parts = typeof value === 'string' ? value.split('\t') : [];
        const family = parts[0] || 'Georgia';
        const style = Number(parts[1] || 0);
        return { fontFamily: family, fontName: family, size: positiveNumber(parts[2], fallbackSize), weight: style === 1 || style === 3 ? 700 : fallbackWeight,
            italic: style === 2 || style === 3 ? true : fallbackItalic };
    }
    function parseStroke(value, fallback) {
        if (!value || typeof value !== 'object')
            return fallback;
        const rawType = String(value.type || fallback.type).replaceAll(' ', '_');
        const type = rawType === 'Dashes' || rawType === 'Rounded_Dashes' || rawType === 'Dots' ? rawType : 'Solid';
        return { type, width: positiveNumber(value.width, fallback.width) };
    }
    function normalizeLineStyle(value) {
        const normalized = String(value || 'Splines').replaceAll(' ', '_');
        return normalized === 'Jagged' || normalized === 'SplinesWithSmoothedCoastlines' ? normalized : 'Splines';
    }
    function normalizeOceanWaves(value) {
        const normalized = String(value || 'Ripples').replaceAll(' ', '');
        if (normalized === 'Blur' || normalized === 'Ripples' || normalized === 'ConcentricWaves' || normalized === 'FadingConcentricWaves' || normalized === 'None')
            return normalized;
        return 'Ripples';
    }
    function defaultProjectSettings(size, blank, seed) {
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
    async function fetchGenerationResources(locale, books) {
        if (typeof fetch !== 'function')
            return null;
        try {
            const response = await fetch('/editor/api/assets/generation-resources', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ locale: normalizeNameLocale(locale), books: Array.isArray(books) ? books : [] }) });
            if (!response.ok)
                return null;
            const value = await response.json();
            return value?.ok ? value : null;
        }
        catch {
            return null;
        }
    }
    function normalizeNameLocale(value) {
        const locale = String(value || 'ru').trim().toLowerCase().split(/[-_]/, 1)[0];
        return locale === 'ru' ? 'ru' : 'en';
    }
    function defaultWorldSize(size) { return size <= 1024 ? 2500 : size >= 4096 ? 6000 : 4000; }
    function parseProjectJson(text) { const parsed = JSON.parse(text); if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
        throw new Error('Invalid Nortantis project'); return parsed; }
    function extractLong(text, key) { const match = text.match(new RegExp(`"${key}"\\s*:\\s*(-?\\d+)`)); return match?.[1] || null; }
    function stringLong(value, fallback) { if (typeof value === 'bigint')
        return value.toString(); if (typeof value === 'number' && Number.isFinite(value))
        return Math.trunc(value).toString(); if (typeof value === 'string' && /^-?\d+$/.test(value))
        return value; return fallback; }
    function randomSignedLong() { const bytes = new Uint32Array(2); crypto.getRandomValues(bytes); const value = (BigInt(bytes[0]) << 32n) | BigInt(bytes[1]); return (value >= (1n << 63n) ? value - (1n << 64n) : value).toString(); }
    function decodeBase64Utf8(value) { const binary = atob(value); const bytes = new Uint8Array(binary.length); for (let i = 0; i < binary.length; i++)
        bytes[i] = binary.charCodeAt(i); return UTF8_DECODER.decode(bytes); }
    async function gzipBase64Utf8(value) {
        if (typeof CompressionStream === 'undefined')
            return encodeBase64Utf8(value);
        const stream = new Blob([UTF8.encode(value)]).stream().pipeThrough(new CompressionStream('gzip'));
        const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
        return encodeBytesBase64(bytes);
    }
    async function gunzipBase64Utf8(value) {
        const bytes = decodeBytesBase64(value);
        if (typeof DecompressionStream === 'undefined' || bytes[0] !== 0x1f || bytes[1] !== 0x8b)
            return UTF8_DECODER.decode(bytes);
        const stream = new Blob([copyToArrayBuffer(bytes)]).stream().pipeThrough(new DecompressionStream('gzip'));
        return UTF8_DECODER.decode(await new Response(stream).arrayBuffer());
    }
    function copyToArrayBuffer(bytes) {
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        return copy.buffer;
    }
    function encodeBytesBase64(bytes) { let binary = ''; const chunk = 0x8000; for (let i = 0; i < bytes.length; i += chunk)
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk)); return btoa(binary); }
    function decodeBytesBase64(value) { const binary = atob(value); const bytes = new Uint8Array(binary.length); for (let i = 0; i < binary.length; i++)
        bytes[i] = binary.charCodeAt(i); return bytes; }
    function encodeBase64Utf8(value) { const bytes = UTF8.encode(value); let binary = ''; const chunk = 0x8000; for (let i = 0; i < bytes.length; i += chunk)
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk)); return btoa(binary); }
    function positiveNumber(value, fallback) { const number = Number(value); return Number.isFinite(number) && number > 0 ? number : fallback; }
    function positiveInt(value, fallback) { return Math.max(1, Math.round(positiveNumber(value, fallback))); }
    function clampInt(value, min, max) { return Math.max(min, Math.min(max, value)); }
    function snapBoundary(value, max) { if (Math.abs(value) < 1e-6)
        return 0; if (Math.abs(value - max) < 1e-6)
        return max; return Math.max(0, Math.min(max, value)); }
    function onBorder(x, y, width, height) { return x <= 1e-5 || y <= 1e-5 || Math.abs(x - width) <= 1e-5 || Math.abs(y - height) <= 1e-5; }
    function averagePolygon(polygon, fallback) { if (!polygon?.length)
        return { ...fallback }; let x = 0, y = 0; for (const point of polygon) {
        x += point[0];
        y += point[1];
    } return { x: x / polygon.length, y: y / polygon.length }; }
    function dedupePolygon(polygon) { const result = []; for (const point of polygon) {
        const last = result.at(-1);
        if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) > 1e-6)
            result.push(point);
    } if (result.length > 1 && Math.hypot(result[0][0] - result.at(-1)[0], result[0][1] - result.at(-1)[1]) <= 1e-6)
        result.pop(); return result; }
    function dedupeKeys(keys) { const result = []; for (const key of keys)
        if (result.at(-1) !== key)
            result.push(key); if (result.length > 1 && result[0] === result.at(-1))
        result.pop(); return result; }
    function parseColor(value, fallback) { if (Array.isArray(value) && value.length >= 3)
        return [clamp255(value[0]), clamp255(value[1]), clamp255(value[2]), clamp255(value[3] ?? 255)]; if (typeof value === 'string') {
        const parts = value.split(',').map(Number);
        if (parts.length >= 3 && parts.every(Number.isFinite))
            return [clamp255(parts[0]), clamp255(parts[1]), clamp255(parts[2]), clamp255(parts[3] ?? 255)];
    } return [...fallback]; }
    function clamp255(value) { return Math.max(0, Math.min(255, Math.round(Number(value) || 0))); }
    function rgbaString(color) { return color.join(','); }
    function rgbaCss(color) { return `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${color[3] / 255})`; }
    function pointString(point) { return `${point[0]},${point[1]}`; }
    function parsePoint(value) { if (Array.isArray(value) && value.length >= 2) {
        const x = Number(value[0]), y = Number(value[1]);
        return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
    } if (typeof value === 'string') {
        const parts = value.split(',').map(Number);
        return parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1]) ? [parts[0], parts[1]] : null;
    } return null; }
    function varyColor(base, rand) { const shift = () => Math.round((rand.nextDouble() - 0.5) * 34); return [clamp255(base[0] + shift()), clamp255(base[1] + shift()), clamp255(base[2] + shift()), base[3]]; }
    function hashNoise(x, y, seed) { const s = Number(BigInt(seed) & 0xffffffffn) || 1; const value = Math.sin(x * 127.1 + y * 311.7 + s * 0.000001) * 43758.5453123; return (value - Math.floor(value)) * 2 - 1; }
})(NortantisClient || (NortantisClient = {}));
var NortantisClient;
(function (NortantisClient) {
    class RasterImage {
        canvas;
        context;
        constructor(width, height) {
            this.canvas = typeof document === 'undefined' ? new OffscreenCanvas(width, height) : document.createElement('canvas');
            this.canvas.width = Math.max(1, Math.trunc(width));
            this.canvas.height = Math.max(1, Math.trunc(height));
            const context = this.canvas.getContext('2d', { willReadFrequently: true });
            if (!context)
                throw new Error('2D canvas unavailable');
            this.context = context;
        }
        get width() { return this.canvas.width; }
        get height() { return this.canvas.height; }
        clear() {
            this.context.clearRect(0, 0, this.width, this.height);
        }
        clone() {
            const result = new RasterImage(this.width, this.height);
            result.context.drawImage(this.canvas, 0, 0);
            return result;
        }
        imageData(rect) {
            if (!rect)
                return this.context.getImageData(0, 0, this.width, this.height);
            return this.context.getImageData(Math.trunc(rect.x), Math.trunc(rect.y), Math.trunc(rect.width), Math.trunc(rect.height));
        }
        putImageData(data, x = 0, y = 0) {
            this.context.putImageData(data, Math.trunc(x), Math.trunc(y));
        }
        static async fromBase64(base64) {
            if (!base64)
                return null;
            const blob = RasterImage.base64ToBlob(base64, 'image/png');
            let source;
            let width;
            let height;
            if (typeof createImageBitmap === 'function') {
                const bitmap = await createImageBitmap(blob);
                source = bitmap;
                width = bitmap.width;
                height = bitmap.height;
            }
            else {
                const objectUrl = URL.createObjectURL(blob);
                try {
                    const image = await new Promise((resolve, reject) => {
                        const element = new Image();
                        element.onload = () => resolve(element);
                        element.onerror = reject;
                        element.src = objectUrl;
                    });
                    source = image;
                    width = image.naturalWidth;
                    height = image.naturalHeight;
                }
                finally {
                    URL.revokeObjectURL(objectUrl);
                }
            }
            const result = new RasterImage(width, height);
            result.context.drawImage(source, 0, 0);
            source.close?.();
            return result;
        }
        static base64ToBlob(base64, contentType) {
            const binary = atob(base64);
            const bytes = new Uint8Array(binary.length);
            for (let index = 0; index < binary.length; index += 1)
                bytes[index] = binary.charCodeAt(index);
            return new Blob([bytes], { type: contentType });
        }
    }
    NortantisClient.RasterImage = RasterImage;
})(NortantisClient || (NortantisClient = {}));
var NortantisClient;
(function (NortantisClient) {
    class ImageHelperPort {
        static normalizedGray(data, offset) {
            return (data[offset] + data[offset + 1] + data[offset + 2]) * data[offset + 3] / (3 * 255 * 255);
        }
        static gray(data, offset) {
            return Math.round(this.normalizedGray(data, offset) * 255);
        }
        static maskWithImage(image1, image2, mask) {
            const width = Math.min(image1.width, image2.width, mask.width);
            const height = Math.min(image1.height, image2.height, mask.height);
            const first = image1.context.getImageData(0, 0, width, height);
            const second = image2.context.getImageData(0, 0, width, height);
            const maskData = mask.context.getImageData(0, 0, width, height);
            const result = new NortantisClient.RasterImage(width, height);
            const output = result.context.createImageData(width, height);
            for (let index = 0; index < output.data.length; index += 4) {
                const level = this.normalizedGray(maskData.data, index);
                const inverse = 1 - level;
                output.data[index] = Math.trunc(level * first.data[index] + inverse * second.data[index]);
                output.data[index + 1] = Math.trunc(level * first.data[index + 1] + inverse * second.data[index + 1]);
                output.data[index + 2] = Math.trunc(level * first.data[index + 2] + inverse * second.data[index + 2]);
                output.data[index + 3] = Math.trunc(level * first.data[index + 3] + inverse * second.data[index + 3]);
            }
            result.context.putImageData(output, 0, 0);
            return result;
        }
        static maskWithColor(image, color, mask, invertMask) {
            const width = Math.min(image.width, mask.width);
            const height = Math.min(image.height, mask.height);
            const source = image.context.getImageData(0, 0, width, height);
            const maskData = mask.context.getImageData(0, 0, width, height);
            const result = new NortantisClient.RasterImage(width, height);
            const output = result.context.createImageData(width, height);
            for (let index = 0; index < output.data.length; index += 4) {
                const maskLevelRaw = Math.trunc(this.normalizedGray(maskData.data, index) * color[3]);
                const maskLevel = invertMask ? 255 - maskLevelRaw : maskLevelRaw;
                const srcAlpha = 255 - maskLevel;
                const [r, g, b, a] = this.sourceOver([source.data[index], source.data[index + 1], source.data[index + 2], source.data[index + 3]], [color[0], color[1], color[2], srcAlpha]);
                output.data[index] = r;
                output.data[index + 1] = g;
                output.data[index + 2] = b;
                output.data[index + 3] = a;
            }
            result.context.putImageData(output, 0, 0);
            return result;
        }
        static sourceOver(destination, source) {
            const sa = source[3];
            if (sa <= 0)
                return [...destination];
            if (sa >= 255 || destination[3] <= 0)
                return [...source];
            const da = destination[3];
            const outA = sa + Math.trunc((da * (255 - sa) + 127) / 255);
            if (outA <= 0)
                return [0, 0, 0, 0];
            const blend = (sc, dc) => {
                const premultiplied = sc * sa + Math.trunc((dc * da * (255 - sa) + 127) / 255);
                return NortantisClient.clamp(Math.trunc((premultiplied + Math.trunc(outA / 2)) / outA), 0, 255);
            };
            return [blend(source[0], destination[0]), blend(source[1], destination[1]), blend(source[2], destination[2]), NortantisClient.clamp(outA, 0, 255)];
        }
        static createGaussianKernel(size) {
            if (size === 0)
                return [[1]];
            const sigma = size / 6;
            const resultSize = size * 2;
            const denominator = sigma * Math.sqrt(2 * Math.PI);
            const kernel = Array.from({ length: resultSize }, () => new Array(resultSize).fill(0));
            let sum = 0;
            for (let x = 0; x < resultSize; x += 1) {
                const xd = Math.abs(size - x - 0.5);
                for (let y = 0; y < resultSize; y += 1) {
                    const yd = Math.abs(size - y - 0.5);
                    const d = Math.sqrt(xd * xd + yd * yd);
                    const value = Math.exp(-(d * d) / (2 * sigma * sigma)) / denominator;
                    kernel[y][x] = value;
                    sum += value;
                }
            }
            for (const row of kernel)
                for (let x = 0; x < row.length; x += 1)
                    row[x] /= sum;
            return kernel;
        }
        static getGaussianMode(kernelSize) {
            if (kernelSize === 0)
                return 0;
            const sigma = kernelSize / 6;
            return 1 / (sigma * Math.sqrt(2 * Math.PI));
        }
        static createPositiveSincKernel(size, scale) {
            if (size === 0)
                return [[1]];
            const kernel = Array.from({ length: size }, () => new Array(size).fill(0));
            let sum = 0;
            for (let x = 0; x < size; x += 1) {
                const xd = Math.abs(size / 2 - x - 0.5);
                for (let y = 0; y < size; y += 1) {
                    const yd = Math.abs(size / 2 - y - 0.5);
                    const valueAt = Math.sqrt(xd * xd + yd * yd) * scale;
                    const sinc = valueAt === 0 ? 1 : Math.sin(valueAt) / valueAt;
                    const value = Math.max(0, sinc);
                    kernel[y][x] = value;
                    sum += value;
                }
            }
            if (sum !== 0)
                for (const row of kernel)
                    for (let x = 0; x < row.length; x += 1)
                        row[x] /= sum;
            return kernel;
        }
        static convolveGrayscaleThenScale(image, kernel, scale) {
            const width = image.width;
            const height = image.height;
            const input = image.context.getImageData(0, 0, width, height);
            const output = new NortantisClient.RasterImage(width, height);
            const data = output.context.createImageData(width, height);
            const kh = kernel.length;
            const kw = kernel[0]?.length || 0;
            const oy = Math.floor(kh / 2);
            const ox = Math.floor(kw / 2);
            for (let y = 0; y < height; y += 1) {
                for (let x = 0; x < width; x += 1) {
                    let sum = 0;
                    for (let ky = 0; ky < kh; ky += 1) {
                        const sy = y + ky - oy;
                        if (sy < 0 || sy >= height)
                            continue;
                        for (let kx = 0; kx < kw; kx += 1) {
                            const sx = x + kx - ox;
                            if (sx < 0 || sx >= width)
                                continue;
                            const sourceOffset = (sy * width + sx) * 4;
                            sum += this.normalizedGray(input.data, sourceOffset) * kernel[ky][kx];
                        }
                    }
                    const level = NortantisClient.clamp(Math.trunc(sum * scale * 255), 0, 255);
                    const offset = (y * width + x) * 4;
                    data.data[offset] = level;
                    data.data[offset + 1] = level;
                    data.data[offset + 2] = level;
                    data.data[offset + 3] = 255;
                }
            }
            output.context.putImageData(data, 0, 0);
            return output;
        }
        static gaussianBlurGrayscale(image, blurLevel, scale = 1) {
            if (blurLevel <= 0)
                return image.clone();
            const sigma = blurLevel / 6;
            const radius = Math.max(1, blurLevel);
            const kernel = new Float64Array(radius * 2);
            let sum = 0;
            for (let index = 0; index < kernel.length; index += 1) {
                const distance = Math.abs(radius - index - 0.5);
                const value = Math.exp(-(distance * distance) / (2 * sigma * sigma));
                kernel[index] = value;
                sum += value;
            }
            for (let index = 0; index < kernel.length; index += 1)
                kernel[index] /= sum;
            const width = image.width;
            const height = image.height;
            const input = image.context.getImageData(0, 0, width, height);
            const horizontal = new Float32Array(width * height);
            const outputValues = new Float32Array(width * height);
            for (let y = 0; y < height; y += 1) {
                for (let x = 0; x < width; x += 1) {
                    let value = 0;
                    for (let k = 0; k < kernel.length; k += 1) {
                        const sx = x + k - radius;
                        if (sx < 0 || sx >= width)
                            continue;
                        value += this.normalizedGray(input.data, (y * width + sx) * 4) * kernel[k];
                    }
                    horizontal[y * width + x] = value;
                }
            }
            for (let y = 0; y < height; y += 1) {
                for (let x = 0; x < width; x += 1) {
                    let value = 0;
                    for (let k = 0; k < kernel.length; k += 1) {
                        const sy = y + k - radius;
                        if (sy < 0 || sy >= height)
                            continue;
                        value += horizontal[sy * width + x] * kernel[k];
                    }
                    outputValues[y * width + x] = value;
                }
            }
            const result = new NortantisClient.RasterImage(width, height);
            const resultData = result.context.createImageData(width, height);
            for (let pixel = 0; pixel < outputValues.length; pixel += 1) {
                const value = NortantisClient.clamp(Math.trunc(outputValues[pixel] * scale * 255), 0, 255);
                const offset = pixel * 4;
                resultData.data[offset] = value;
                resultData.data[offset + 1] = value;
                resultData.data[offset + 2] = value;
                resultData.data[offset + 3] = 255;
            }
            result.context.putImageData(resultData, 0, 0);
            return result;
        }
        static blurAndScale(image, blurLevel, scale) {
            return this.gaussianBlurGrayscale(image, blurLevel, scale);
        }
        static applyColorMask(context, mask, color, x = 0, y = 0, inverse = false) {
            const data = mask.context.getImageData(0, 0, mask.width, mask.height);
            const overlay = new NortantisClient.RasterImage(mask.width, mask.height);
            const output = overlay.context.createImageData(mask.width, mask.height);
            for (let offset = 0; offset < output.data.length; offset += 4) {
                let alpha = this.gray(data.data, offset) / 255;
                if (inverse)
                    alpha = 1 - alpha;
                output.data[offset] = color[0];
                output.data[offset + 1] = color[1];
                output.data[offset + 2] = color[2];
                output.data[offset + 3] = NortantisClient.clamp(Math.trunc(alpha * color[3]), 0, 255);
            }
            overlay.context.putImageData(output, 0, 0);
            context.drawImage(overlay.canvas, x, y);
        }
        static multiplyMask(image, allowedMask) {
            const width = Math.min(image.width, allowedMask.width);
            const height = Math.min(image.height, allowedMask.height);
            const source = image.context.getImageData(0, 0, width, height);
            const allowed = allowedMask.context.getImageData(0, 0, width, height);
            const result = new NortantisClient.RasterImage(width, height);
            const output = result.context.createImageData(width, height);
            for (let offset = 0; offset < output.data.length; offset += 4) {
                const multiplier = this.normalizedGray(allowed.data, offset);
                const level = NortantisClient.clamp(Math.trunc(this.gray(source.data, offset) * multiplier), 0, 255);
                output.data[offset] = level;
                output.data[offset + 1] = level;
                output.data[offset + 2] = level;
                output.data[offset + 3] = 255;
            }
            result.context.putImageData(output, 0, 0);
            return result;
        }
        static invertMask(mask) {
            const source = mask.context.getImageData(0, 0, mask.width, mask.height);
            const result = new NortantisClient.RasterImage(mask.width, mask.height);
            const output = result.context.createImageData(mask.width, mask.height);
            for (let offset = 0; offset < output.data.length; offset += 4) {
                const value = 255 - this.gray(source.data, offset);
                output.data[offset] = value;
                output.data[offset + 1] = value;
                output.data[offset + 2] = value;
                output.data[offset + 3] = 255;
            }
            result.context.putImageData(output, 0, 0);
            return result;
        }
        static colorizeMulti(base, regionIndex, regions, algorithm) {
            if (algorithm === 'none')
                return base.clone();
            const source = base.context.getImageData(0, 0, base.width, base.height);
            const result = new NortantisClient.RasterImage(base.width, base.height);
            const output = result.context.createImageData(base.width, base.height);
            const hsvCache = new Map();
            for (const [id, color] of regions)
                hsvCache.set(id, NortantisClient.rgbToHsv(color[0], color[1], color[2]));
            for (let pixel = 0; pixel < regionIndex.length; pixel += 1) {
                const offset = pixel * 4;
                const hsv = hsvCache.get(regionIndex[pixel]);
                if (!hsv) {
                    output.data.set(source.data.subarray(offset, offset + 4), offset);
                    continue;
                }
                const level = this.normalizedGray(source.data, offset);
                let value = hsv[2];
                if (algorithm === 'algorithm2') {
                    const intensity = hsv[2] * 255;
                    value = ((intensity / 255) * (intensity + 2 * level * (255 - intensity))) / 255;
                }
                else if (algorithm === 'algorithm3') {
                    if (hsv[2] < 0.5)
                        value = level * (hsv[2] * 2);
                    else {
                        const range = (1 - hsv[2]) * 2;
                        value = range * level + (1 - range);
                    }
                }
                const rgb = NortantisClient.hsvToRgb(hsv[0], hsv[1], NortantisClient.clamp(value, 0, 1));
                output.data[offset] = rgb[0];
                output.data[offset + 1] = rgb[1];
                output.data[offset + 2] = rgb[2];
                output.data[offset + 3] = 255;
            }
            result.context.putImageData(output, 0, 0);
            return result;
        }
        static binaryMaskFromCanvas(canvas) {
            const source = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);
            const result = new NortantisClient.RasterImage(canvas.width, canvas.height);
            const output = result.context.createImageData(canvas.width, canvas.height);
            for (let offset = 0; offset < output.data.length; offset += 4) {
                const value = source.data[offset + 3] > 0 || source.data[offset] > 127 ? 255 : 0;
                output.data[offset] = value;
                output.data[offset + 1] = value;
                output.data[offset + 2] = value;
                output.data[offset + 3] = 255;
            }
            result.context.putImageData(output, 0, 0);
            return result;
        }
    }
    NortantisClient.ImageHelperPort = ImageHelperPort;
})(NortantisClient || (NortantisClient = {}));
var NortantisClient;
(function (NortantisClient) {
    NortantisClient.JAVA_RENDER_LAYER_ORDER = [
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
    ];
    NortantisClient.JAVA_REFERENCE_CLASSES = {
        mapCreator: 'nortantis.MapCreator',
        worldGraph: 'nortantis.WorldGraph',
        curveCreator: 'nortantis.CurveCreator',
        imageHelper: 'nortantis.platform.ImageHelper',
        roadDrawer: 'nortantis.RoadDrawer',
        riverDrawer: 'nortantis.RiverDrawer',
        iconDrawer: 'nortantis.IconDrawer',
        textDrawer: 'nortantis.TextDrawer',
        awtPainter: 'nortantis.platform.awt.AwtPainter'
    };
    function convolutionScale(kernelSize, sizeMultiplier) {
        if (kernelSize <= 0 || sizeMultiplier <= 0)
            return 1;
        const referenceSize = Math.trunc(15 * sizeMultiplier);
        const currentSize = Math.trunc(kernelSize * sizeMultiplier);
        if (referenceSize <= 0 || currentSize <= 0)
            return 1;
        return NortantisClient.ImageHelperPort.getGaussianMode(referenceSize) / NortantisClient.ImageHelperPort.getGaussianMode(currentSize);
    }
    NortantisClient.convolutionScale = convolutionScale;
    function coastlineStrokeCompensation(targetStrokeWidth) {
        return targetStrokeWidth >= 1 ? 1 : targetStrokeWidth;
    }
    NortantisClient.coastlineStrokeCompensation = coastlineStrokeCompensation;
})(NortantisClient || (NortantisClient = {}));
var NortantisClient;
(function (NortantisClient) {
    class CurveCreatorPort {
        static defaultDistanceBetweenPoints = 4.0;
        static createCurveSegment(p0, p1, p2, p3, distanceBetweenPoints) {
            const numPoints = Math.trunc(NortantisClient.distance(p1, p2) * (1 / distanceBetweenPoints));
            if (numPoints === 0)
                return [{ ...p1 }, { ...p2 }];
            const curve = [];
            const t0 = 0;
            const t1 = this.calcT(t0, p0, p1);
            const t2 = this.calcT(t1, p1, p2);
            const t3 = this.calcT(t2, p2, p3);
            const step = (t2 - t1) / numPoints;
            for (let t = t1; t < t2; t += step) {
                const a1 = NortantisClient.add(NortantisClient.multiply(p0, (t1 - t) / (t1 - t0)), NortantisClient.multiply(p1, (t - t0) / (t1 - t0)));
                const a2 = NortantisClient.add(NortantisClient.multiply(p1, (t2 - t) / (t2 - t1)), NortantisClient.multiply(p2, (t - t1) / (t2 - t1)));
                const a3 = NortantisClient.add(NortantisClient.multiply(p2, (t3 - t) / (t3 - t2)), NortantisClient.multiply(p3, (t - t2) / (t3 - t2)));
                const b1 = NortantisClient.add(NortantisClient.multiply(a1, (t2 - t) / (t2 - t0)), NortantisClient.multiply(a2, (t - t0) / (t2 - t0)));
                const b2 = NortantisClient.add(NortantisClient.multiply(a2, (t3 - t) / (t3 - t1)), NortantisClient.multiply(a3, (t - t1) / (t3 - t1)));
                const c = NortantisClient.add(NortantisClient.multiply(b1, (t2 - t) / (t2 - t1)), NortantisClient.multiply(b2, (t - t1) / (t2 - t1)));
                if (!Number.isNaN(c.x) && !Number.isNaN(c.y))
                    curve.push(c);
            }
            return curve;
        }
        static createCurve(path, distanceBetweenPoints = this.defaultDistanceBetweenPoints) {
            if (!path || path.length < 2)
                return [];
            if (path.length === 2)
                return path.map((value) => ({ ...value }));
            const fakeControlPointWeight = 1;
            const p0 = NortantisClient.add(path[0], NortantisClient.multiply(NortantisClient.subtract(path[0], path[1]), fakeControlPointWeight));
            const last = path[path.length - 1];
            const previous = path[path.length - 2];
            const p3 = NortantisClient.add(last, NortantisClient.multiply(NortantisClient.subtract(last, previous), fakeControlPointWeight));
            const pathToUse = [p0, ...path.map((value) => ({ ...value })), p3];
            const curve = [{ ...path[0] }];
            for (let i = 0; i < pathToUse.length - 1; i += 1) {
                const s0 = i === 0 ? pathToUse[0] : pathToUse[i - 1];
                const s1 = pathToUse[i];
                const s2 = pathToUse[i + 1];
                const s3 = i === pathToUse.length - 2 ? pathToUse[i + 1] : pathToUse[i + 2];
                const segment = this.createCurveSegment(s0, s1, s2, s3, distanceBetweenPoints);
                for (let j = 1; j < segment.length; j += 1)
                    curve.push(segment[j]);
            }
            const curveLast = curve[curve.length - 1];
            if (curveLast.x !== last.x || curveLast.y !== last.y)
                curve.push({ ...last });
            return curve;
        }
        static calcT(t, p0, p1) {
            const a = Math.pow(p1.x - p0.x, 2) + Math.pow(p1.y - p0.y, 2);
            const b = Math.pow(a, 0.5);
            const alpha = 0.5;
            return Math.pow(b, alpha) + t;
        }
    }
    NortantisClient.CurveCreatorPort = CurveCreatorPort;
})(NortantisClient || (NortantisClient = {}));
var NortantisClient;
(function (NortantisClient) {
    class StrokePort {
        static apply(context, stroke, resolutionScale) {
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
        static rgbaCss(color) {
            return `rgba(${color[0]},${color[1]},${color[2]},${color[3] / 255})`;
        }
        static drawPolyline(context, points, color, stroke, resolutionScale = 1) {
            if (!points || points.length < 2)
                return;
            if (stroke !== undefined)
                this.apply(context, stroke, resolutionScale);
            if (color)
                context.strokeStyle = this.rgbaCss(color);
            context.beginPath();
            for (let index = 0; index < points.length; index += 1) {
                const item = points[index];
                const x = Array.isArray(item) ? item[0] : item.x;
                const y = Array.isArray(item) ? item[1] : item.y;
                if (index === 0)
                    context.moveTo(x, y);
                else
                    context.lineTo(x, y);
            }
            context.stroke();
        }
    }
    NortantisClient.StrokePort = StrokePort;
})(NortantisClient || (NortantisClient = {}));
var NortantisClient;
(function (NortantisClient) {
    class OperationJournal {
        entries = [];
        nextSequence = 1;
        clear() {
            this.entries = [];
            this.nextSequence = 1;
        }
        record(operation) {
            const entry = {
                sequence: this.nextSequence++,
                revision: null,
                operation: structuredClone(operation),
                status: 'pending'
            };
            this.entries.push(entry);
            return entry;
        }
        acknowledge(revision, operations) {
            let operationIndex = 0;
            for (const entry of this.entries) {
                if (entry.status !== 'pending')
                    continue;
                if (operationIndex >= operations.length)
                    break;
                entry.status = 'acknowledged';
                entry.revision = revision;
                operationIndex += 1;
            }
        }
        discard(operations) {
            let remaining = operations.length;
            for (let index = this.entries.length - 1; index >= 0 && remaining > 0; index -= 1) {
                if (this.entries[index].status !== 'pending')
                    continue;
                this.entries.splice(index, 1);
                remaining -= 1;
            }
        }
        pruneThroughRevision(revision) {
            this.entries = this.entries.filter((entry) => entry.revision == null || entry.revision > revision);
        }
        pendingOperations() {
            return this.entries
                .filter((entry) => entry.status === 'pending')
                .map((entry) => structuredClone(entry.operation));
        }
        snapshot() {
            return this.entries.map((entry) => ({ ...entry, operation: structuredClone(entry.operation) }));
        }
    }
    NortantisClient.OperationJournal = OperationJournal;
})(NortantisClient || (NortantisClient = {}));
var NortantisClient;
(function (NortantisClient) {
    class RendererDocument {
        settings = null;
        metadata = null;
        images = null;
        centers = new Map();
        edges = new Map();
        regions = new Map();
        roads = [];
        rivers = [];
        texts = [];
        icons = [];
        revision = 0;
        terrainVersion = 0;
        regionVersion = 0;
        edgesByCenters = new Map();
        customBoundaryEdges = new Set();
        load(model) {
            this.terrainVersion++;
            this.regionVersion = 0;
            this.settings = model.settings;
            this.metadata = model.metadata;
            this.images = model.images;
            this.centers.clear();
            this.edges.clear();
            this.regions.clear();
            this.customBoundaryEdges.clear();
            for (const center of model.topology.centers)
                this.centers.set(center.index, center);
            for (const edge of model.topology.edges)
                this.edges.set(edge.index, edge);
            for (const region of model.regions)
                this.regions.set(region.id, region);
            this.rebuildEdgeIndex();
            this.roads = model.roads || [];
            this.rivers = model.rivers || [];
            this.texts = model.texts || [];
            this.icons = model.icons || [];
            this.revision = Number(model.metadata?.revision || 0);
        }
        mergeDelta(delta) {
            if (!delta.commandTypes || delta.commandTypes.some(type => /^(terrain|region|river)\./.test(type)))
                this.terrainVersion++;
            const drawRegionColorsChanged = this.settings != null && delta.settings != null
                && this.settings.drawRegionColors !== delta.settings.drawRegionColors;
            if (drawRegionColorsChanged || (delta.regions !== undefined && this.regionsDiffer(delta.regions)))
                this.regionVersion++;
            this.settings = delta.settings || this.settings;
            const changed = new Set();
            for (const center of delta.topology?.centers || []) {
                this.centers.set(center.index, center);
                changed.add(center.index);
            }
            for (const edge of delta.topology?.edges || [])
                this.edges.set(edge.index, edge);
            this.rebuildEdgeIndex();
            if (delta.regions) {
                this.regions.clear();
                for (const region of delta.regions)
                    this.regions.set(region.id, region);
            }
            if (delta.roads)
                this.roads = delta.roads;
            if (delta.rivers)
                this.rivers = delta.rivers;
            if (delta.texts)
                this.texts = delta.texts;
            if (delta.icons)
                this.icons = delta.icons;
            this.revision = delta.revision;
            return changed;
        }
        reconcileDelta(delta, optimisticOperations) {
            const changed = this.mergeDelta(delta);
            for (const operation of optimisticOperations) {
                if (this.operationWasOverwrittenByDelta(operation, delta)) {
                    for (const id of this.applyLocalOperation(operation))
                        changed.add(id);
                }
                else {
                    this.restoreOptimisticSetting(operation);
                }
            }
            return changed;
        }
        prepareOperation(operation) {
            const prepared = structuredClone(operation);
            const type = String(prepared.type || '');
            if (type === 'region.boundary.draw' || type === 'region.boundary.erase')
                return this.prepareBoundaryOperation(prepared);
            if (type === 'region.paint')
                return this.prepareRegionPaintOperation(prepared);
            if (type === 'region.islands.lasso')
                return this.prepareIslandOperation(prepared);
            return prepared;
        }
        toRenderModel() {
            if (!this.settings || !this.images)
                throw new Error('Render model is unavailable');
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
        textAtProjectPoint(x, y) {
            if (!this.texts.length)
                return null;
            const point = this.graphPoint(x, y);
            const resolution = this.settings?.resolution || 1;
            let best = null;
            let bestDistance = Number.POSITIVE_INFINITY;
            for (const text of this.texts) {
                const distance = Math.hypot(text.x - point.x, text.y - point.y);
                const style = this.settings?.textStyles?.[text.textType] || this.settings?.textStyles?.Other_mountains;
                const threshold = Math.max(24 * resolution, Number(style?.size || 24) * resolution * Math.max(1.5, Math.min(5, String(text.text || '').length * 0.28)));
                if (distance <= threshold && distance < bestDistance) {
                    best = text;
                    bestDistance = distance;
                }
            }
            if (!best)
                return null;
            const result = structuredClone(best);
            const project = this.projectTuple([best.x, best.y]);
            result.x = project[0];
            result.y = project[1];
            return result;
        }
        regionAtProjectPoint(x, y) {
            const center = this.closestCenter(x, y, true);
            if (!center || center.regionId == null)
                return null;
            const color = this.regions.get(center.regionId)?.color || [185, 148, 93, 255];
            const hex = `#${color.slice(0, 3).map(value => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')).join('')}`;
            return { regionId: center.regionId, color: hex };
        }
        editorTopologyPolygons() {
            if (!this.settings)
                return [];
            const result = [];
            for (const center of this.centers.values()) {
                const graphPoints = center.polygon?.length && center.polygon.length >= 3
                    ? center.polygon
                    : this.outerPointsForCenter(center);
                if (graphPoints.length < 3)
                    continue;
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
        applyLocalOperation(operation) {
            const changed = new Set();
            const type = String(operation.type || '');
            if (type === 'terrain.stroke' || type === 'terrain.brush') {
                this.terrainVersion++;
                const ids = Array.isArray(operation.clientCenterIds) && operation.clientCenterIds.length > 0
                    ? operation.clientCenterIds.map((id) => Number(id)).filter(Number.isInteger)
                    : this.findCentersForStroke(operation);
                const water = operation.mode === 'water';
                for (const id of ids) {
                    const center = this.centers.get(id);
                    if (!center)
                        continue;
                    center.isWater = water;
                    center.isLake = false;
                    if (water)
                        center.regionId = null;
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
                if (this.settings)
                    this.settings.drawRegionBoundaries = true;
                const prepared = Array.isArray(operation.clientBoundaryEdgeIds) ? operation : this.prepareBoundaryOperation(operation);
                const ids = this.numberArray(prepared.clientBoundaryEdgeIds);
                const drawing = type === 'region.boundary.draw';
                const mergePairs = [];
                if (drawing) {
                    const sourceRegionId = Number(prepared.clientSourceRegionId);
                    const createdRegionId = Number(prepared.clientCreatedRegionId);
                    const splitIds = this.numberArray(prepared.clientSplitCenterIds);
                    if (Number.isInteger(sourceRegionId) && Number.isInteger(createdRegionId) && splitIds.length) {
                        const sourceColor = this.regions.get(sourceRegionId)?.color || [185, 148, 93, 255];
                        this.regions.set(createdRegionId, { id: createdRegionId, color: [...sourceColor] });
                        for (const centerId of splitIds) {
                            const center = this.centers.get(centerId);
                            if (!center || center.isWater || center.regionId !== sourceRegionId)
                                continue;
                            center.regionId = createdRegionId;
                            this.addCenterAndNeighbors(changed, centerId);
                        }
                        this.regionVersion++;
                    }
                }
                for (const id of ids) {
                    const edge = this.edges.get(id);
                    if (!edge)
                        continue;
                    if (drawing)
                        this.customBoundaryEdges.add(id);
                    else
                        this.customBoundaryEdges.delete(id);
                    if (!drawing && edge.d0 != null && edge.d1 != null) {
                        const left = this.centers.get(edge.d0)?.regionId;
                        const right = this.centers.get(edge.d1)?.regionId;
                        if (left != null && right != null && left !== right)
                            mergePairs.push([left, right]);
                    }
                    if (edge.d0 != null)
                        this.addCenterAndNeighbors(changed, edge.d0);
                    if (edge.d1 != null)
                        this.addCenterAndNeighbors(changed, edge.d1);
                }
                if (!drawing) {
                    for (const [left, right] of mergePairs)
                        this.mergeLocalRegions(left, right, changed);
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
                        if (!center || center.isWater)
                            continue;
                        if (center.regionId !== targetRegionId)
                            visualChanged = true;
                        center.regionId = targetRegionId;
                        this.addCenterAndNeighbors(changed, id);
                    }
                    this.regions.set(targetRegionId, { id: targetRegionId, color });
                    if (this.settings)
                        this.settings.drawRegionColors = true;
                    if (visualChanged) {
                        this.regionVersion++;
                        this.terrainVersion++;
                        this.refreshEdgeFlags(changed);
                    }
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
                        if (!center || center.isWater)
                            continue;
                        center.regionId = targetRegionId;
                        this.addCenterAndNeighbors(changed, id);
                    }
                    this.regions.set(targetRegionId, { id: targetRegionId, color });
                    if (this.settings)
                        this.settings.drawRegionColors = true;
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
                    if (Number.isFinite(operation.x) && Number.isFinite(operation.y))
                        Object.assign(text, this.graphPoint(operation.x, operation.y));
                }
            }
            if (type === 'text.delete') {
                this.texts = this.texts.filter(text => text.index !== Number(operation.index)).map((text, index) => ({ ...text, index }));
            }
            if ((type === 'road.add' || type === 'road.draw') && this.settings) {
                const points = this.operationPoints(operation).map(p => this.graphPoint(p.x, p.y));
                if (points.length > 1) {
                    this.roads.push({ points: points.map(p => [p.x, p.y]) });
                    this.settings.drawRoads = true;
                }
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
                this.rivers = this.rivers.filter(river => !this.polylinesClose(river.nodes.map(node => [node.x, node.y]), line.map(p => [p.x, p.y]), radius));
            }
            if (type === 'icon.center.set') {
                const imageBase64 = String(operation.clientImageBase64 || '');
                if (!imageBase64)
                    return changed;
                const center = this.closestCenter(Number(operation.x), Number(operation.y), true);
                if (!center)
                    return changed;
                this.icons = this.icons.filter(icon => Math.hypot(icon.centerX - center.x, icon.centerY - center.y) > 4);
                const size = Math.max(18, Number(operation.clientIconSize || 42) * (this.settings?.resolution || 1));
                this.icons.push({ type: String(operation.iconKind || 'mountains'), x: center.x - size / 2, y: center.y - size / 2, centerX: center.x, centerY: center.y, width: size, height: size, imageBase64, contentMaskBase64: '', shadingMaskBase64: '' });
                this.addCenterAndNeighbors(changed, center.index);
            }
            if (type === 'trees.center.set' || type === 'trees.stroke') {
                const imageBase64 = String(operation.clientImageBase64 || '');
                if (!imageBase64)
                    return changed;
                const ids = Array.isArray(operation.clientCenterIds) ? this.numberArray(operation.clientCenterIds) : this.findCentersForStroke(operation);
                const density = Math.max(0.1, Math.min(1, Number(operation.density ?? 0.5)));
                for (const id of ids) {
                    const center = this.centers.get(id);
                    if (!center || center.isWater)
                        continue;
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
                    if (onlyTrees && icon.type !== 'trees')
                        return true;
                    return !points.some(point => Math.hypot(icon.centerX - point.x, icon.centerY - point.y) <= radius + Math.max(icon.width, icon.height) * 0.3);
                });
            }
            return changed;
        }
        boundsForCenters(ids) {
            let result = null;
            for (const id of ids) {
                const center = this.centers.get(id);
                if (!center)
                    continue;
                const polygon = center.polygon?.length ? center.polygon : center.pieces.flatMap(piece => piece.points);
                if (polygon.length)
                    result = NortantisClient.rectUnion(result, NortantisClient.boundsForPoints(polygon));
            }
            return result;
        }
        prepareRegionPaintOperation(operation) {
            const target = this.closestCenter(Number(operation.x), Number(operation.y), true);
            if (!target || target.regionId == null)
                return operation;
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
        prepareIslandOperation(operation) {
            const polygon = this.operationPoints(operation).map(point => this.graphPoint(point.x, point.y));
            if (polygon.length < 3)
                return operation;
            const selected = [...this.centers.values()]
                .filter(center => !center.isWater && this.pointInsidePolygon({ x: center.x, y: center.y }, polygon))
                .map(center => center.index);
            if (!selected.length)
                return operation;
            return { ...operation, clientTargetRegionId: this.nextRegionId(), clientCenterIds: selected.sort((a, b) => a - b) };
        }
        prepareBoundaryOperation(operation) {
            const type = String(operation.type || '');
            const line = this.operationPoints(operation).map(point => this.graphPoint(point.x, point.y));
            if (line.length < 2)
                return operation;
            const radius = Math.max(3, Number(operation.radius || 0) * (this.settings?.resolution || 1));
            if (type === 'region.boundary.erase') {
                const ids = [...this.edges.values()]
                    .filter(edge => edge.regionBoundary && this.edgeDistanceToLine(edge, line) <= radius)
                    .map(edge => edge.index);
                return { ...operation, clientBoundaryEdgeIds: ids };
            }
            const source = this.closestCenterGraph(line[0], true);
            const sourceRegionId = source?.regionId;
            if (sourceRegionId == null)
                return operation;
            const allowed = [...this.edges.values()].filter(edge => {
                if (edge.d0 == null || edge.d1 == null)
                    return false;
                const left = this.centers.get(edge.d0);
                const right = this.centers.get(edge.d1);
                return Boolean(left && right && !left.isWater && !right.isWater && left.regionId === sourceRegionId && right.regionId === sourceRegionId);
            });
            if (!allowed.length)
                return operation;
            const cornerPoints = new Map();
            const adjacency = new Map();
            const endpoint = (edge, first) => {
                const id = first ? edge.v0 : edge.v1;
                const explicit = first ? edge.v0Point : edge.v1Point;
                const tuple = explicit || (edge.points.length ? edge.points[first ? 0 : edge.points.length - 1] : null);
                if (!tuple)
                    return null;
                const key = id != null ? `c:${id}` : `p:${Math.round(tuple[0] * 1000)}:${Math.round(tuple[1] * 1000)}`;
                return { key, point: { x: tuple[0], y: tuple[1] } };
            };
            for (const edge of allowed) {
                const a = endpoint(edge, true);
                const b = endpoint(edge, false);
                if (!a || !b || a.key === b.key)
                    continue;
                cornerPoints.set(a.key, a.point);
                cornerPoints.set(b.key, b.point);
                (adjacency.get(a.key) || adjacency.set(a.key, []).get(a.key)).push(edge);
                (adjacency.get(b.key) || adjacency.set(b.key, []).get(b.key)).push(edge);
            }
            if (cornerPoints.size < 2)
                return operation;
            const nearestKey = (point, excluded) => {
                let best = null;
                let distance = Number.POSITIVE_INFINITY;
                for (const [key, candidate] of cornerPoints) {
                    if (key === excluded)
                        continue;
                    const next = (candidate.x - point.x) ** 2 + (candidate.y - point.y) ** 2;
                    if (next < distance) {
                        distance = next;
                        best = key;
                    }
                }
                return best;
            };
            const average = this.averageNeighborDistance();
            const closed = line.length >= 4 && this.distance(line[0], line[line.length - 1]) <= Math.max(radius * 1.5, average * 1.35);
            const waypoints = [];
            const start = nearestKey(line[0]);
            if (!start)
                return operation;
            waypoints.push(start);
            let accumulated = 0;
            let previous = line[0];
            const spacing = Math.max(8, average * 0.65);
            for (let index = 1; index < line.length - 1; index++) {
                accumulated += this.distance(previous, line[index]);
                previous = line[index];
                if (accumulated < spacing)
                    continue;
                const key = nearestKey(line[index], waypoints[waypoints.length - 1]);
                if (key) {
                    waypoints.push(key);
                    accumulated = 0;
                }
            }
            const end = closed ? start : nearestKey(line[line.length - 1], waypoints[waypoints.length - 1]);
            if (end && (closed || end !== waypoints[waypoints.length - 1]))
                waypoints.push(end);
            if (waypoints.length < 2)
                return operation;
            const orderedEdges = [];
            for (let index = 0; index < waypoints.length - 1; index++) {
                const segment = this.shortestBoundaryPath(waypoints[index], waypoints[index + 1], adjacency, cornerPoints, line, Math.max(8, radius));
                if (!segment.length)
                    return operation;
                for (const edge of segment)
                    if (orderedEdges.at(-1)?.index !== edge.index)
                        orderedEdges.push(edge);
            }
            if (!orderedEdges.length)
                return operation;
            const blocked = new Set(orderedEdges.map(edge => edge.index));
            let splitCenters = null;
            for (const edge of orderedEdges) {
                if (edge.d0 == null || edge.d1 == null)
                    continue;
                const leftCenter = this.centers.get(edge.d0);
                const rightCenter = this.centers.get(edge.d1);
                if (!leftCenter || !rightCenter || leftCenter.regionId !== sourceRegionId || rightCenter.regionId !== sourceRegionId)
                    continue;
                const left = this.collectRegionComponentWithBlockedEdges(edge.d0, sourceRegionId, blocked);
                const right = this.collectRegionComponentWithBlockedEdges(edge.d1, sourceRegionId, blocked);
                if (!left.size || !right.size || this.sameNumberSet(left, right))
                    continue;
                splitCenters = left.size <= right.size ? left : right;
                break;
            }
            // A boundary which does not actually divide the source region is rejected on
            // the client. Do not defer this to Java during persistence.
            if (!splitCenters?.size)
                return operation;
            const createdRegionId = this.nextRegionId();
            const snappedPoints = waypoints.map(key => {
                const point = cornerPoints.get(key);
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
        shortestBoundaryPath(start, end, adjacency, corners, targetLine, attractionScale) {
            if (start === end)
                return [];
            const distances = new Map([[start, 0]]);
            const previous = new Map();
            const queue = [];
            const push = (entry) => {
                queue.push(entry);
                let index = queue.length - 1;
                while (index > 0) {
                    const parent = (index - 1) >> 1;
                    if (queue[parent].distance <= entry.distance)
                        break;
                    queue[index] = queue[parent];
                    index = parent;
                }
                queue[index] = entry;
            };
            const pop = () => {
                if (!queue.length)
                    return null;
                const result = queue[0];
                const tail = queue.pop();
                if (queue.length) {
                    let index = 0;
                    while (true) {
                        const left = index * 2 + 1;
                        if (left >= queue.length)
                            break;
                        const right = left + 1;
                        const child = right < queue.length && queue[right].distance < queue[left].distance ? right : left;
                        if (queue[child].distance >= tail.distance)
                            break;
                        queue[index] = queue[child];
                        index = child;
                    }
                    queue[index] = tail;
                }
                return result;
            };
            push({ key: start, distance: 0 });
            const otherKey = (edge, key) => {
                const keys = this.edgeCornerKeys(edge);
                if (!keys)
                    return null;
                return keys[0] === key ? keys[1] : keys[1] === key ? keys[0] : null;
            };
            while (queue.length) {
                const node = pop();
                if (node.distance !== distances.get(node.key))
                    continue;
                if (node.key === end)
                    break;
                for (const edge of adjacency.get(node.key) || []) {
                    const next = otherKey(edge, node.key);
                    if (!next)
                        continue;
                    const a = corners.get(node.key);
                    const b = corners.get(next);
                    if (!a || !b)
                        continue;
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
            if (!previous.has(end))
                return [];
            const reversed = [];
            let current = end;
            while (current !== start) {
                const step = previous.get(current);
                if (!step)
                    return [];
                reversed.push(step.edge);
                current = step.key;
            }
            return reversed.reverse();
        }
        edgeCornerKeys(edge) {
            const tupleA = edge.v0Point || edge.points[0];
            const tupleB = edge.v1Point || edge.points[edge.points.length - 1];
            if (!tupleA || !tupleB)
                return null;
            const key = (id, point) => id != null ? `c:${id}` : `p:${Math.round(point[0] * 1000)}:${Math.round(point[1] * 1000)}`;
            return [key(edge.v0, tupleA), key(edge.v1, tupleB)];
        }
        collectRegionComponent(startId, regionId) {
            return this.collectRegionComponentWithBlockedEdges(startId, regionId, new Set());
        }
        collectRegionComponentWithBlockedEdges(startId, regionId, blockedEdges) {
            const result = new Set();
            const queue = [startId];
            let cursor = 0;
            while (cursor < queue.length) {
                const id = queue[cursor++];
                if (result.has(id))
                    continue;
                const center = this.centers.get(id);
                if (!center || center.isWater || center.regionId !== regionId)
                    continue;
                result.add(id);
                for (const neighbor of center.neighbors) {
                    const edge = this.edgesByCenters.get(this.centerPairKey(id, neighbor));
                    if (edge && (blockedEdges.has(edge.index) || edge.regionBoundary || this.customBoundaryEdges.has(edge.index)))
                        continue;
                    queue.push(neighbor);
                }
            }
            return result;
        }
        sameNumberSet(first, second) {
            if (first.size !== second.size)
                return false;
            for (const value of first)
                if (!second.has(value))
                    return false;
            return true;
        }
        mergeLocalRegions(first, second, changed) {
            if (first === second)
                return;
            const retained = Math.min(first, second);
            const removed = Math.max(first, second);
            for (const center of this.centers.values()) {
                if (center.regionId !== removed)
                    continue;
                center.regionId = retained;
                this.addCenterAndNeighbors(changed, center.index);
            }
            this.regions.delete(removed);
            this.regionVersion++;
        }
        nextRegionId() {
            let largest = -1;
            for (const id of this.regions.keys())
                largest = Math.max(largest, id);
            for (const center of this.centers.values())
                if (center.regionId != null)
                    largest = Math.max(largest, center.regionId);
            return largest + 1;
        }
        regionsDiffer(next) {
            if (next.length !== this.regions.size)
                return true;
            for (const region of next) {
                const current = this.regions.get(region.id);
                if (!current || current.color.some((value, index) => value !== region.color[index]))
                    return true;
            }
            return false;
        }
        operationWasOverwrittenByDelta(operation, delta) {
            const type = String(operation.type || '');
            if (type === 'terrain.stroke' || type === 'terrain.brush' || type.startsWith('region.boundary.'))
                return Boolean(delta.topology?.centers?.length || delta.topology?.edges?.length);
            if (type === 'region.paint' || type === 'region.islands.lasso')
                return delta.regions !== undefined || Boolean(delta.topology?.centers?.length);
            if (type === 'road.add' || type === 'road.draw' || type === 'road.erase')
                return delta.roads !== undefined;
            if (type === 'river.draw' || type === 'river.erase')
                return delta.rivers !== undefined;
            if (type === 'text.add' || type === 'text.update' || type === 'text.delete')
                return delta.texts !== undefined;
            if (/^(icon|trees|relief)\./.test(type))
                return delta.icons !== undefined;
            return false;
        }
        restoreOptimisticSetting(operation) {
            if (!this.settings)
                return;
            const type = String(operation.type || '');
            if (type === 'region.paint' || type === 'region.islands.lasso')
                this.settings.drawRegionColors = true;
            else if (type.startsWith('region.boundary.'))
                this.settings.drawRegionBoundaries = true;
            else if (type === 'road.add' || type === 'road.draw')
                this.settings.drawRoads = true;
            else if (type === 'text.add')
                this.settings.drawText = true;
        }
        findCentersForStroke(operation) {
            const points = this.operationPoints(operation);
            const radius = Number(operation.radius || 0);
            const resolution = this.settings?.resolution || 1;
            const selected = new Set();
            for (const sample of points) {
                let sampleSelected = false;
                const graphPoint = this.graphPoint(sample.x, sample.y);
                const radiusPixels = radius * resolution;
                let closest = null;
                let closestDistance = Number.POSITIVE_INFINITY;
                for (const center of this.centers.values()) {
                    const d = Math.hypot(center.x - graphPoint.x, center.y - graphPoint.y);
                    if (d < closestDistance) {
                        closestDistance = d;
                        closest = center;
                    }
                    if (d <= radiusPixels || center.pieces.some((piece) => piece.points.some(([x, y]) => Math.hypot(x - graphPoint.x, y - graphPoint.y) <= radiusPixels))) {
                        selected.add(center.index);
                        sampleSelected = true;
                    }
                }
                if (!sampleSelected && closest)
                    selected.add(closest.index);
            }
            return [...selected];
        }
        operationPoints(operation) {
            return (Array.isArray(operation.points) ? operation.points : [[operation.x, operation.y]])
                .map((p) => ({ x: Number(Array.isArray(p) ? p[0] : p.x), y: Number(Array.isArray(p) ? p[1] : p.y) }))
                .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
        }
        graphPoint(x, y) {
            const resolution = this.settings?.resolution || 1;
            const padding = this.settings?.borderPadding || 0;
            return { x: x * resolution - padding, y: y * resolution - padding };
        }
        projectTuple(point) {
            const resolution = this.settings?.resolution || 1;
            const padding = this.settings?.borderPadding || 0;
            return [(point[0] + padding) / resolution, (point[1] + padding) / resolution];
        }
        closestCenter(projectX, projectY, editableOnly = false) {
            return this.closestCenterGraph(this.graphPoint(projectX, projectY), editableOnly);
        }
        closestCenterGraph(point, editableOnly = false) {
            let best = null;
            let bestDistance = Number.POSITIVE_INFINITY;
            for (const center of this.centers.values()) {
                if (editableOnly && (center.isWater || center.regionId == null))
                    continue;
                const d = (center.x - point.x) ** 2 + (center.y - point.y) ** 2;
                if (d < bestDistance) {
                    bestDistance = d;
                    best = center;
                }
            }
            return best;
        }
        refreshEdgeFlags(changed) {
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
        rebuildEdgeIndex() {
            this.edgesByCenters.clear();
            for (const edge of this.edges.values()) {
                if (edge.d0 != null && edge.d1 != null)
                    this.edgesByCenters.set(this.centerPairKey(edge.d0, edge.d1), edge);
            }
        }
        centerPairKey(first, second) {
            return first < second ? `${first}:${second}` : `${second}:${first}`;
        }
        addCenterAndNeighbors(changed, id) {
            changed.add(id);
            for (const neighbor of this.centers.get(id)?.neighbors || [])
                changed.add(neighbor);
        }
        outerPointsForCenter(center) {
            const unique = new Map();
            for (const piece of center.pieces || []) {
                for (let index = 1; index < piece.points.length; index++) {
                    const point = piece.points[index];
                    unique.set(`${Math.round(point[0] * 1000)}:${Math.round(point[1] * 1000)}`, point);
                }
            }
            return [...unique.values()].sort((a, b) => Math.atan2(a[1] - center.y, a[0] - center.x) - Math.atan2(b[1] - center.y, b[0] - center.x));
        }
        numberArray(value) {
            return Array.isArray(value) ? value.map(Number).filter(Number.isInteger) : [];
        }
        averageNeighborDistance() {
            let total = 0;
            let count = 0;
            for (const center of this.centers.values()) {
                for (const neighborId of center.neighbors) {
                    if (neighborId <= center.index)
                        continue;
                    const neighbor = this.centers.get(neighborId);
                    if (!neighbor)
                        continue;
                    total += Math.hypot(center.x - neighbor.x, center.y - neighbor.y);
                    count++;
                    if (count >= 600)
                        return total / count;
                }
            }
            return count ? total / count : 42;
        }
        edgeDistanceToLine(edge, line) {
            let best = Number.POSITIVE_INFINITY;
            const edgePoints = edge.points.map(([x, y]) => ({ x, y }));
            for (const point of edgePoints)
                best = Math.min(best, this.pointDistanceToPolyline(point, line));
            for (const point of line)
                best = Math.min(best, this.pointDistanceToPolyline(point, edgePoints));
            return best;
        }
        pointDistanceToPolyline(point, line) {
            if (!line.length)
                return Number.POSITIVE_INFINITY;
            if (line.length === 1)
                return this.distance(point, line[0]);
            let best = Number.POSITIVE_INFINITY;
            for (let index = 0; index < line.length - 1; index++)
                best = Math.min(best, this.pointSegmentDistance(point, line[index], line[index + 1]));
            return best;
        }
        pointSegmentDistance(point, start, end) {
            const dx = end.x - start.x;
            const dy = end.y - start.y;
            if (!dx && !dy)
                return this.distance(point, start);
            const t = NortantisClient.clamp(((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy), 0, 1);
            return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
        }
        polylinesClose(first, second, radius) {
            const a = first.map(([x, y]) => ({ x, y }));
            const b = second.map(([x, y]) => ({ x, y }));
            return a.some(point => this.pointDistanceToPolyline(point, b) <= radius) || b.some(point => this.pointDistanceToPolyline(point, a) <= radius);
        }
        pointInsidePolygon(point, polygon) {
            let inside = false;
            for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
                const a = polygon[i];
                const b = polygon[j];
                if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / ((b.y - a.y) || Number.EPSILON) + a.x)
                    inside = !inside;
            }
            return inside;
        }
        distance(first, second) { return Math.hypot(first.x - second.x, first.y - second.y); }
        parseHex(value) {
            if (!/^#[0-9a-fA-F]{6}$/.test(value))
                return null;
            return [parseInt(value.slice(1, 3), 16), parseInt(value.slice(3, 5), 16), parseInt(value.slice(5, 7), 16), 255];
        }
    }
    NortantisClient.RendererDocument = RendererDocument;
})(NortantisClient || (NortantisClient = {}));
var NortantisClient;
(function (NortantisClient) {
    class RoadDrawerPort {
        static draw(context, document) {
            const settings = document.settings;
            if (!settings?.drawRoads || !settings.roadStyle)
                return;
            context.save();
            context.translate(settings.borderPadding, settings.borderPadding);
            context.strokeStyle = NortantisClient.StrokePort.rgbaCss(settings.roadColor);
            NortantisClient.StrokePort.apply(context, settings.roadStyle, settings.resolution);
            for (const road of document.roads) {
                if (!road.points || road.points.length < 2)
                    continue;
                const controlPoints = road.points.map(([x, y]) => ({ x, y }));
                const curve = NortantisClient.CurveCreatorPort.createCurve(controlPoints, NortantisClient.CurveCreatorPort.defaultDistanceBetweenPoints);
                NortantisClient.StrokePort.drawPolyline(context, curve.length >= 2 ? curve : controlPoints);
            }
            context.restore();
        }
    }
    NortantisClient.RoadDrawerPort = RoadDrawerPort;
})(NortantisClient || (NortantisClient = {}));
var NortantisClient;
(function (NortantisClient) {
    class RiverDrawerPort {
        static draw(context, document) {
            const settings = document.settings;
            if (!settings)
                return;
            context.save();
            context.translate(settings.borderPadding, settings.borderPadding);
            context.strokeStyle = NortantisClient.StrokePort.rgbaCss(settings.riverColor);
            context.lineCap = 'round';
            context.lineJoin = 'round';
            for (const river of document.rivers)
                this.drawRiver(context, river, document);
            context.restore();
        }
        static drawRiver(context, river, document) {
            const nodes = river.nodes || [];
            if (nodes.length < 2 || !document.settings)
                return;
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
        static calcWidth(level, resolution) {
            return resolution * Math.sqrt(Math.max(0, level) * 0.5);
        }
        static findJunctionWidth(current, endpoint, fallback, document) {
            const entries = [];
            for (let index = 0; index < document.rivers.length; index += 1) {
                const river = document.rivers[index];
                if (!river.nodes || river.nodes.length < 2)
                    continue;
                const first = river.nodes[0];
                const last = river.nodes[river.nodes.length - 1];
                let level = null;
                if (Math.hypot(first.x - endpoint.x, first.y - endpoint.y) < 1e-5)
                    level = first.widthLevelToNext;
                else if (Math.hypot(last.x - endpoint.x, last.y - endpoint.y) < 1e-5)
                    level = river.nodes[river.nodes.length - 2].widthLevelToNext;
                if (level != null)
                    entries.push({ width: level, current: river === current, order: index });
            }
            if (entries.length <= 1)
                return fallback;
            entries.sort((a, b) => b.width - a.width || a.order - b.order);
            const currentIndex = entries.findIndex((entry, index) => index < 2 && entry.current);
            if (currentIndex < 0)
                return fallback;
            const partner = entries[currentIndex === 0 ? 1 : 0];
            return this.calcWidth(partner.width, document.settings?.resolution || 1);
        }
        static buildSegmentPath(nodes, segmentIndex, document) {
            const settings = document.settings;
            const start = nodes[segmentIndex];
            const end = nodes[segmentIndex + 1];
            const segmentCount = nodes.length - 1;
            const isEndSegment = segmentIndex === 0 || segmentIndex === segmentCount - 1;
            const edge = document.edges.get(start.edgeIndexToNext);
            const edgePoints = edge?.points;
            if (!isEndSegment && edgePoints && edgePoints.length >= 2) {
                const first = edgePoints[0];
                const last = edgePoints[edgePoints.length - 1];
                const forward = Math.hypot(first[0] - start.x, first[1] - start.y)
                    + Math.hypot(last[0] - end.x, last[1] - end.y)
                    <= Math.hypot(first[0] - end.x, first[1] - end.y)
                        + Math.hypot(last[0] - start.x, last[1] - start.y);
                return (forward ? edgePoints : edgePoints.slice().reverse()).map(([x, y]) => ({ x, y }));
            }
            const p1 = { x: start.x, y: start.y };
            const p2 = { x: end.x, y: end.y };
            if (settings.lineStyle === 'Jagged') {
                const random = new NortantisClient.JavaRandom(start.seedToNext || '0');
                const result = [p1];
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
            const curve = NortantisClient.CurveCreatorPort.createCurveSegment(p0, p1, p2, p3, NortantisClient.CurveCreatorPort.defaultDistanceBetweenPoints);
            if (!curve.length || NortantisClient.distance(curve[curve.length - 1], p2) > 1e-5)
                curve.push(p2);
            return curve;
        }
        static meanCenterWidth(document) {
            let total = 0;
            let count = 0;
            for (const center of document.centers.values()) {
                for (const neighborId of center.neighbors) {
                    if (neighborId <= center.index)
                        continue;
                    const neighbor = document.centers.get(neighborId);
                    if (!neighbor)
                        continue;
                    total += Math.hypot(center.x - neighbor.x, center.y - neighbor.y);
                    count += 1;
                }
            }
            return count ? total / count : 42;
        }
        static subdivideInterior(a, b, width, minLength, random, result) {
            const segmentLength = NortantisClient.distance(a, b);
            if (segmentLength < minLength)
                return;
            const maxDisplacement = Math.min(width, segmentLength / 4);
            if (maxDisplacement <= 0)
                return;
            const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const length = Math.hypot(dx, dy);
            if (!length)
                return;
            const displacement = (random.nextDouble() * 2 - 1) * maxDisplacement;
            const displaced = { x: mid.x + (-dy / length) * displacement, y: mid.y + (dx / length) * displacement };
            this.subdivideInterior(a, displaced, width * 0.5, minLength, random, result);
            result.push(displaced);
            this.subdivideInterior(displaced, b, width * 0.5, minLength, random, result);
        }
        static drawSmoothTransition(context, path, fromWidth, currentWidth, toWidth) {
            if (path.length < 2)
                return;
            const widthAtStart = (fromWidth + currentWidth) / 2;
            const widthAtEnd = (toWidth + currentWidth) / 2;
            let previousWidth = widthAtStart;
            let pathSoFar = [path[0]];
            let pathLength = 0;
            for (let index = 1; index < path.length; index += 1)
                pathLength += NortantisClient.distance(path[index - 1], path[index]);
            if (!pathLength)
                return;
            let lengthSoFar = 0;
            for (let index = 1; index < path.length; index += 1) {
                const ratio = lengthSoFar / pathLength;
                const width = ratio < 0.5
                    ? (1 - ratio * 2) * widthAtStart + ratio * 2 * currentWidth
                    : (1 - (ratio - 0.5)) * currentWidth + (ratio - 0.5) * widthAtEnd;
                pathSoFar.push(path[index]);
                if (Math.abs(width - previousWidth) > 1e-6) {
                    context.lineWidth = previousWidth;
                    NortantisClient.StrokePort.drawPolyline(context, pathSoFar);
                    pathSoFar = [path[index]];
                    previousWidth = width;
                }
                lengthSoFar += NortantisClient.distance(path[index - 1], path[index]);
            }
            if (pathSoFar.length > 1) {
                context.lineWidth = widthAtEnd;
                NortantisClient.StrokePort.drawPolyline(context, pathSoFar);
            }
        }
    }
    NortantisClient.RiverDrawerPort = RiverDrawerPort;
})(NortantisClient || (NortantisClient = {}));
var NortantisClient;
(function (NortantisClient) {
    class IconDrawerPort {
        cache = new Map();
        cacheEntries = 0;
        pixelCache = new WeakMap();
        async draw(context, document, landTexture, landBackground, oceanTexture, landMask) {
            const settings = document.settings;
            if (!settings)
                return;
            const icons = document.icons;
            const decodedIcons = new Array(icons.length);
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
                if (icon.proceduralKind)
                    continue;
                const decoded = decodedIcons[index];
                if (!decoded)
                    continue;
                this.drawIcon(context, icon, decoded, settings, landPixels, backgroundPixels, oceanPixels, landMaskPixels);
            }
        }
        decode(icon) {
            if (!icon.imageBase64)
                return Promise.resolve(null);
            if (!icon.contentMaskBase64 || !icon.shadingMaskBase64) {
                return NortantisClient.RasterImage.fromBase64(icon.imageBase64).then(image => {
                    if (!image)
                        return null;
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
            if (existing)
                return existing;
            const promise = Promise.all([
                NortantisClient.RasterImage.fromBase64(icon.imageBase64),
                NortantisClient.RasterImage.fromBase64(icon.contentMaskBase64),
                NortantisClient.RasterImage.fromBase64(icon.shadingMaskBase64)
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
        cachedPixels(image) {
            if (!image)
                return null;
            const cached = this.pixelCache.get(image);
            if (cached)
                return cached;
            const pixels = image.imageData();
            this.pixelCache.set(image, pixels);
            return pixels;
        }
        drawIcon(context, icon, decoded, settings, landPixels, backgroundPixels, oceanPixels, landMaskPixels) {
            const x = Math.trunc(icon.centerX) - Math.trunc(icon.width / 2) + settings.borderPadding;
            const y = Math.trunc(icon.centerY) - Math.trunc(icon.height / 2) + settings.borderPadding;
            const width = Math.max(1, Math.round(icon.width));
            const height = Math.max(1, Math.round(icon.height));
            const clippedX = Math.max(0, x);
            const clippedY = Math.max(0, y);
            const clippedWidth = Math.min(x + width, context.canvas.width) - clippedX;
            const clippedHeight = Math.min(y + height, context.canvas.height) - clippedY;
            if (clippedWidth <= 0 || clippedHeight <= 0)
                return;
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
                    const content = NortantisClient.ImageHelperPort.gray(contentPixels.data, maskOffset) / 255;
                    const shading = NortantisClient.ImageHelperPort.gray(shadingPixels.data, (shadingY * shadingPixels.width + shadingX) * 4) / 255;
                    const mapColor = [mapPixels.data[dstOffset], mapPixels.data[dstOffset + 1], mapPixels.data[dstOffset + 2], mapPixels.data[dstOffset + 3]];
                    const mapX = clippedX + px - settings.borderPadding;
                    const mapY = clippedY + py - settings.borderPadding;
                    const pixel = (data, fallback) => {
                        if (!data || mapX < 0 || mapY < 0 || mapX >= data.width || mapY >= data.height)
                            return fallback;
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
                    const linear = (weight, first, second) => Math.trunc(weight * first + (1 - weight) * second);
                    const background = [
                        linear(content, linear(shading, bgColorNoIcons[0], landTextureColor[0]), mapColor[0]),
                        linear(content, linear(shading, bgColorNoIcons[1], landTextureColor[1]), mapColor[1]),
                        linear(content, linear(shading, bgColorNoIcons[2], landTextureColor[2]), mapColor[2]),
                        linear(content, linear(shading, bgColorNoIcons[3], landTextureColor[3]), mapColor[3])
                    ];
                    const iconColor = [iconPixels.data[srcOffset], iconPixels.data[srcOffset + 1], iconPixels.data[srcOffset + 2], iconPixels.data[srcOffset + 3]];
                    const out = NortantisClient.ImageHelperPort.sourceOver(background, iconColor);
                    mapPixels.data[dstOffset] = out[0];
                    mapPixels.data[dstOffset + 1] = out[1];
                    mapPixels.data[dstOffset + 2] = out[2];
                    mapPixels.data[dstOffset + 3] = out[3];
                }
            }
            context.putImageData(mapPixels, clippedX, clippedY);
        }
    }
    NortantisClient.IconDrawerPort = IconDrawerPort;
})(NortantisClient || (NortantisClient = {}));
var NortantisClient;
(function (NortantisClient) {
    class TextDrawerPort {
        static draw(context, document) {
            const settings = document.settings;
            if (!settings?.drawText)
                return;
            context.save();
            context.translate(settings.borderPadding, settings.borderPadding);
            // Generated labels are layout-managed. Manual labels stay exactly where the user
            // put them, but still act as blockers so auto labels never draw through them.
            const manual = document.texts.filter(text => !text.generated);
            const generated = document.texts.filter(text => text.generated);
            const occupied = [];
            for (const text of manual) {
                const bounds = this.measureTextBounds(context, text, settings);
                if (bounds)
                    occupied.push(bounds);
            }
            // Java TextDrawer also treats city artwork as occupied when placing generated text.
            for (const icon of document.icons) {
                if (icon.type !== 'cities')
                    continue;
                occupied.push({
                    left: icon.centerX - icon.width * 0.58,
                    right: icon.centerX + icon.width * 0.58,
                    top: icon.centerY - icon.height * 0.58,
                    bottom: icon.centerY + icon.height * 0.58
                });
            }
            for (const text of generated) {
                const bounds = this.measureTextBounds(context, text, settings);
                if (!bounds)
                    continue;
                const style = settings.textStyles[text.textType] || settings.textStyles.Other_mountains;
                const margin = Math.max(4, (style?.size || 22) * settings.constants.sizeMultiplier * 0.12);
                if (occupied.some(other => this.overlaps(bounds, other, margin)))
                    continue;
                occupied.push(bounds);
                this.drawText(context, text, settings);
            }
            for (const text of manual)
                this.drawText(context, text, settings);
            context.restore();
        }
        static overlaps(a, b, margin) {
            return !(a.right + margin <= b.left || a.left - margin >= b.right || a.bottom + margin <= b.top || a.top - margin >= b.bottom);
        }
        static measureTextBounds(context, text, settings) {
            if (!text.text)
                return null;
            const style = settings.textStyles[text.textType] || settings.textStyles.Other_mountains;
            if (!style)
                return null;
            const fontSize = Math.max(1, style.size * settings.constants.sizeMultiplier);
            const family = style.fontFamily || style.fontName || 'serif';
            context.save();
            context.font = `${style.italic ? 'italic ' : ''}${style.weight >= 700 ? 'bold ' : ''}${fontSize}px ${JSON.stringify(family)}`;
            const metrics = context.measureText(text.text);
            context.restore();
            const ascent = metrics.actualBoundingBoxAscent || metrics.fontBoundingBoxAscent || fontSize * 0.82;
            const descent = metrics.actualBoundingBoxDescent || metrics.fontBoundingBoxDescent || fontSize * 0.24;
            const spacing = Number.isFinite(text.spacing) ? Math.abs(text.spacing) * ascent / 20 : 0;
            const width = Math.max(fontSize, metrics.width + Math.max(0, [...text.text].length - 1) * spacing);
            const height = Math.max(fontSize, ascent + descent);
            const strokePad = style.boldBackground ? Math.max(1, fontSize * 0.18) : 0;
            const halfWidth = width / 2 + strokePad;
            const halfHeight = height / 2 + strokePad;
            const angle = Number.isFinite(text.angle) ? text.angle : 0;
            const cos = Math.abs(Math.cos(angle));
            const sin = Math.abs(Math.sin(angle));
            // Generated labels are currently straight; this extra curvature allowance keeps the
            // guard correct if a future generator starts using curved river names.
            const curvaturePad = Math.abs(Number(text.curvature) || 0) * Math.min(width, fontSize * 6) * 0.18;
            const rotatedHalfWidth = halfWidth * cos + (halfHeight + curvaturePad) * sin;
            const rotatedHalfHeight = halfWidth * sin + (halfHeight + curvaturePad) * cos + curvaturePad;
            return {
                left: text.x - rotatedHalfWidth,
                right: text.x + rotatedHalfWidth,
                top: text.y - rotatedHalfHeight,
                bottom: text.y + rotatedHalfHeight
            };
        }
        static drawText(context, text, settings) {
            if (!text.text)
                return;
            const style = settings.textStyles[text.textType] || settings.textStyles.Other_mountains;
            if (!style)
                return;
            const fontSize = Math.max(1, style.size * settings.constants.sizeMultiplier);
            const family = style.fontFamily || style.fontName || 'serif';
            context.save();
            context.translate(text.x, text.y);
            context.rotate(text.angle || 0);
            context.textAlign = 'center';
            context.textBaseline = 'middle';
            context.font = `${style.italic ? 'italic ' : ''}${style.weight >= 700 ? 'bold ' : ''}${fontSize}px ${JSON.stringify(family)}`;
            const color = text.colorOverride || settings.textColor;
            const background = text.boldBackgroundColorOverride || settings.boldBackgroundColor;
            const ascent = context.measureText('Mg').fontBoundingBoxAscent || fontSize * 0.8;
            const spacing = Number.isFinite(text.spacing) ? text.spacing * ascent / 20 : 0;
            const curvature = Number.isFinite(text.curvature) ? text.curvature : 0;
            if (style.boldBackground) {
                context.strokeStyle = NortantisClient.StrokePort.rgbaCss(background);
                context.lineWidth = Math.max(1, fontSize * 0.18);
                context.lineJoin = 'round';
                this.drawString(context, text.text, curvature, spacing, true);
            }
            context.fillStyle = NortantisClient.StrokePort.rgbaCss(color);
            this.drawString(context, text.text, curvature, spacing, false);
            context.restore();
        }
        static drawString(context, value, curvature, spacing, stroke) {
            if (Math.abs(curvature) < 1e-6 && Math.abs(spacing) < 1e-6) {
                if (stroke)
                    context.strokeText(value, 0, 0);
                else
                    context.fillText(value, 0, 0);
                return;
            }
            const chars = [...value];
            const widths = chars.map((char) => context.measureText(char).width + spacing);
            const total = widths.reduce((sum, width) => sum + width, 0) - spacing;
            let cursor = -total / 2;
            for (let index = 0; index < chars.length; index += 1) {
                const width = widths[index];
                const x = cursor + width / 2;
                const angleRange = Math.abs(curvature) * Math.PI;
                const radius = angleRange > 0.001 ? total / (2 * angleRange) : 0;
                const theta = total ? 2 * angleRange * x / total : 0;
                const y = radius * (1 - Math.cos(theta)) * Math.sign(curvature);
                const angle = theta * Math.sign(curvature);
                context.save();
                context.translate(radius ? radius * Math.sin(theta) : x, y);
                context.rotate(angle);
                if (stroke)
                    context.strokeText(chars[index], 0, 0);
                else
                    context.fillText(chars[index], 0, 0);
                context.restore();
                cursor += width;
            }
        }
    }
    NortantisClient.TextDrawerPort = TextDrawerPort;
})(NortantisClient || (NortantisClient = {}));
var NortantisClient;
(function (NortantisClient) {
    class ClientMapCreator {
        logger;
        images = null;
        fallbackMap = null;
        iconDrawer = new NortantisClient.IconDrawerPort();
        textureTiles = new Map();
        terrainCache = null;
        constructor(logger) {
            this.logger = logger;
        }
        async setFallbackMap(canvas) {
            if (!canvas.width || !canvas.height)
                return;
            this.fallbackMap = new NortantisClient.RasterImage(canvas.width, canvas.height);
            this.fallbackMap.context.drawImage(canvas, 0, 0);
        }
        async loadImages(model) {
            this.terrainCache = null;
            if (!model) {
                this.images = null;
                return;
            }
            const started = performance.now();
            const [land, landBase, landColoredBeforeIcons, ocean, mapBeforeText, textBackground, grunge, frayedBorderBlur, frayedBorderMask] = await Promise.all([
                NortantisClient.RasterImage.fromBase64(model.land),
                NortantisClient.RasterImage.fromBase64(model.landBase),
                NortantisClient.RasterImage.fromBase64(model.landColoredBeforeIcons),
                NortantisClient.RasterImage.fromBase64(model.ocean),
                NortantisClient.RasterImage.fromBase64(model.mapBeforeText),
                NortantisClient.RasterImage.fromBase64(model.textBackground),
                NortantisClient.RasterImage.fromBase64(model.grunge),
                NortantisClient.RasterImage.fromBase64(model.frayedBorderBlur),
                NortantisClient.RasterImage.fromBase64(model.frayedBorderMask)
            ]);
            this.images = { land, landBase, landColoredBeforeIcons, ocean, mapBeforeText, textBackground, grunge, frayedBorderBlur, frayedBorderMask };
            this.logger?.('CLIENT_IMAGE_HELPER_LOGGING', 'images:decoded', { durationMs: Math.round(performance.now() - started) });
        }
        async render(document, changedCenterIds) {
            const settings = document.settings;
            if (!settings)
                throw new Error('Render settings are unavailable');
            const started = performance.now();
            const output = this.createOutput(settings);
            if (!this.terrainCache || this.terrainCache.version !== document.terrainVersion) {
                this.terrainCache = this.renderTerrain(document);
            }
            const interior = this.terrainCache.image.clone();
            const landTexture = this.terrainCache.land;
            NortantisClient.RiverDrawerPort.draw(interior.context, this.withoutBorder(document));
            NortantisClient.RoadDrawerPort.draw(interior.context, this.withoutBorder(document));
            await this.iconDrawer.draw(interior.context, this.withoutBorder(document), landTexture, this.terrainCache.landBackground, this.terrainCache.oceanForIcons, this.terrainCache.landMask);
            NortantisClient.TextDrawerPort.draw(interior.context, this.withoutBorder(document));
            output.context.clearRect(settings.borderPadding, settings.borderPadding, settings.interiorWidth, settings.interiorHeight);
            output.context.drawImage(interior.canvas, settings.borderPadding, settings.borderPadding);
            this.applyPostEffects(output, document);
            // The retained Java frame already contains border/grunge/fraying. Do not apply
            // those effects twice to its unchanged frame outside the map interior.
            const padding = settings.borderPadding;
            if (padding > 0 && this.fallbackMap?.width === output.width && this.fallbackMap.height === output.height) {
                for (const [x, y, width, height] of [[0, 0, output.width, padding], [0, output.height - padding, output.width, padding],
                    [0, padding, padding, settings.interiorHeight], [output.width - padding, padding, padding, settings.interiorHeight]]) {
                    output.context.clearRect(x, y, width, height);
                    output.context.drawImage(this.fallbackMap.canvas, x, y, width, height, x, y, width, height);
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
        renderTerrain(document) {
            const settings = document.settings;
            const interior = new NortantisClient.RasterImage(settings.interiorWidth, settings.interiorHeight);
            const landMask = this.createLandMask(document);
            const landAndLakeMask = this.createLandAndLakeMask(document);
            const regionIndex = settings.drawRegionColors ? this.createRegionIndex(document) : null;
            const serializedLand = document.regionVersion === 0 ? this.images?.land : null;
            const serializedLandBackground = document.regionVersion === 0
                ? (settings.drawRegionColors ? this.images?.landColoredBeforeIcons : this.images?.land)
                : null;
            let generatedLand = null;
            const getGeneratedLand = () => generatedLand || (generatedLand = this.createLandTexture(document, regionIndex));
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
        withoutBorder(document) {
            // Roads/rivers/text/icon models are serialized in interior pixel coordinates. Their ports read borderPadding.
            // Returning the same document is intentional; callers render into an interior-sized canvas and the ports use zero offset here.
            if (!document.settings || document.settings.borderPadding === 0)
                return document;
            const proxy = Object.create(document);
            proxy.settings = { ...document.settings, borderPadding: 0 };
            return proxy;
        }
        createOutput(settings) {
            if (this.fallbackMap && this.fallbackMap.width === settings.mapWidth && this.fallbackMap.height === settings.mapHeight)
                return this.fallbackMap.clone();
            if (this.images?.mapBeforeText && this.images.mapBeforeText.width === settings.mapWidth && this.images.mapBeforeText.height === settings.mapHeight)
                return this.images.mapBeforeText.clone();
            const result = new NortantisClient.RasterImage(settings.mapWidth, settings.mapHeight);
            result.context.fillStyle = NortantisClient.StrokePort.rgbaCss(settings.oceanColor);
            result.context.fillRect(0, 0, settings.mapWidth, settings.mapHeight);
            return result;
        }
        createLandMask(document) {
            const settings = document.settings;
            const mask = new NortantisClient.RasterImage(settings.interiorWidth, settings.interiorHeight);
            mask.context.fillStyle = '#fff';
            for (const center of document.centers.values()) {
                if (center.isWater)
                    continue;
                this.fillCenterPieces(mask.context, center);
            }
            return mask;
        }
        createLandAndLakeMask(document) {
            const settings = document.settings;
            const mask = new NortantisClient.RasterImage(settings.interiorWidth, settings.interiorHeight);
            mask.context.fillStyle = '#fff';
            for (const center of document.centers.values()) {
                if (center.isWater && !center.isLake)
                    continue;
                this.fillCenterPieces(mask.context, center);
            }
            return mask;
        }
        fillCenterPieces(context, center) {
            // Canvas antialiasing leaves sub-pixel transparent seams when adjacent Voronoi
            // cells are filled independently. Java2D does not expose those seams, so seal
            // every filled polygon with the exact same paint.
            if (center.polygon && center.polygon.length >= 3) {
                context.beginPath();
                context.moveTo(center.polygon[0][0], center.polygon[0][1]);
                for (let index = 1; index < center.polygon.length; index += 1)
                    context.lineTo(center.polygon[index][0], center.polygon[index][1]);
                context.closePath();
                this.fillAndSeal(context);
                return;
            }
            for (const piece of center.pieces || []) {
                if (!piece.points || piece.points.length < 3)
                    continue;
                context.beginPath();
                context.moveTo(piece.points[0][0], piece.points[0][1]);
                for (let index = 1; index < piece.points.length; index += 1)
                    context.lineTo(piece.points[index][0], piece.points[index][1]);
                context.closePath();
                this.fillAndSeal(context);
            }
        }
        fillAndSeal(context) {
            context.fill();
            context.save();
            context.strokeStyle = context.fillStyle;
            context.lineWidth = 1.45;
            context.lineJoin = 'round';
            context.lineCap = 'round';
            context.stroke();
            context.restore();
        }
        createRegionIndex(document) {
            const settings = document.settings;
            const encoded = new NortantisClient.RasterImage(settings.interiorWidth, settings.interiorHeight);
            for (const center of document.centers.values()) {
                if (center.isWater || center.regionId == null)
                    continue;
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
        createLandTexture(document, regionIndex) {
            const settings = document.settings;
            const source = (settings.drawRegionColors ? this.images?.landBase : this.images?.land) || this.images?.land || this.texturedTexture(settings.interiorWidth, settings.interiorHeight, settings.landColor, settings.backgroundRandomSeed, 17);
            if (!settings.drawRegionColors || !regionIndex)
                return source.clone();
            const colors = new Map();
            for (const region of document.regions.values())
                colors.set(region.id, region.color);
            return NortantisClient.ImageHelperPort.colorizeMulti(source, regionIndex, colors, settings.landColorizeAlgorithm);
        }
        texturedTexture(width, height, color, seed, salt) {
            const target = new NortantisClient.RasterImage(width, height);
            const key = `${color.join(',')}:${seed}:${salt}`;
            let tile = this.textureTiles.get(key);
            if (!tile) {
                tile = new NortantisClient.RasterImage(96, 96);
                const data = tile.context.createImageData(tile.width, tile.height);
                const random = new NortantisClient.JavaRandom(BigInt(seed || '1') ^ BigInt(salt * 104729));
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
            const pattern = target.context.createPattern(tile.canvas, 'repeat');
            target.context.fillStyle = pattern || NortantisClient.StrokePort.rgbaCss(color);
            target.context.fillRect(0, 0, width, height);
            return target;
        }
        createOceanTexture(settings) {
            const ocean = this.images?.ocean;
            if (!ocean)
                return this.texturedTexture(settings.interiorWidth, settings.interiorHeight, settings.oceanColor, settings.backgroundRandomSeed, 29);
            const target = new NortantisClient.RasterImage(settings.interiorWidth, settings.interiorHeight);
            target.context.drawImage(ocean.canvas, 0, 0, target.width, target.height);
            return target;
        }
        drawLandTexture(target, land, mask) {
            const layer = new NortantisClient.RasterImage(target.width, target.height);
            layer.context.drawImage(land.canvas, 0, 0, target.width, target.height);
            layer.context.globalCompositeOperation = 'destination-in';
            layer.context.drawImage(mask.canvas, 0, 0);
            layer.context.globalCompositeOperation = 'source-over';
            target.context.drawImage(layer.canvas, 0, 0);
        }
        createCoastShading(document) {
            const settings = document.settings;
            const blurLevel = Math.trunc(settings.coastShadingLevel * settings.constants.sizeMultiplier);
            if (blurLevel <= 0)
                return null;
            const edgeMask = this.createEdgeMask(document, (edge) => edge.coast || edge.lakeShore || (settings.drawRegionBoundaries && edge.regionBoundary), settings.constants.sizeMultiplier);
            let scale = settings.constants.coastlineShadingScale
                * NortantisClient.convolutionScale(settings.coastShadingLevel, settings.constants.sizeMultiplier)
                * NortantisClient.coastlineStrokeCompensation(settings.constants.sizeMultiplier);
            // MapCreator scales the grayscale blur by coastShadingColor alpha before
            // tinting it with the per-region darkening color. Without this, translucent
            // coast shading becomes much too dark in region-color mode.
            if (settings.drawRegionBoundaries && settings.drawRegionColors)
                scale *= settings.coastShadingColor[3] / 255;
            return NortantisClient.ImageHelperPort.blurAndScale(edgeMask, blurLevel, scale);
        }
        applyCoastShading(target, document, blur, landMask, regionIndex, clipToLand) {
            const settings = document.settings;
            const shading = clipToLand ? this.clipMaskTo(blur, landMask) : blur;
            if (settings.drawRegionBoundaries && settings.drawRegionColors && regionIndex) {
                this.applyRegionShading(target.context, shading, regionIndex, document, settings.constants.regionBlurColorScale);
            }
            else
                NortantisClient.ImageHelperPort.applyColorMask(target.context, shading, settings.coastShadingColor);
        }
        applyRegionShading(context, mask, regionIndex, document, scale) {
            const map = context.getImageData(0, 0, mask.width, mask.height);
            const maskData = mask.context.getImageData(0, 0, mask.width, mask.height);
            for (let pixel = 0; pixel < regionIndex.length; pixel += 1) {
                const region = document.regions.get(regionIndex[pixel]);
                if (!region)
                    continue;
                const offset = pixel * 4;
                const alpha = NortantisClient.ImageHelperPort.gray(maskData.data, offset);
                if (!alpha)
                    continue;
                const color = [Math.trunc(region.color[0] * scale), Math.trunc(region.color[1] * scale), Math.trunc(region.color[2] * scale), alpha];
                const dst = [map.data[offset], map.data[offset + 1], map.data[offset + 2], map.data[offset + 3]];
                const out = NortantisClient.ImageHelperPort.sourceOver(dst, color);
                map.data[offset] = out[0];
                map.data[offset + 1] = out[1];
                map.data[offset + 2] = out[2];
                map.data[offset + 3] = out[3];
            }
            context.putImageData(map, 0, 0);
        }
        drawRegionBoundaries(context, document) {
            const settings = document.settings;
            if (!settings.drawRegionBoundaries || !settings.regionBoundaryStyle)
                return;
            context.save();
            for (const edge of document.edges.values()) {
                if (!edge.regionBoundary || edge.points.length < 2)
                    continue;
                NortantisClient.StrokePort.drawPolyline(context, edge.points, settings.regionBoundaryColor, settings.regionBoundaryStyle, settings.resolution);
            }
            context.restore();
        }
        drawOceanEffects(target, document, landMask, landAndLakeMask, oceanForIcons) {
            const settings = document.settings;
            const sizeMultiplier = settings.constants.sizeMultiplierRounded;
            const allowed = settings.drawOceanEffectsInLakes ? NortantisClient.ImageHelperPort.invertMask(landMask) : NortantisClient.ImageHelperPort.invertMask(landAndLakeMask);
            if (settings.oceanWavesLevel > 0 && settings.oceanWavesType !== 'None') {
                let waveMask = null;
                if (settings.oceanWavesType === 'Ripples') {
                    const coast = this.createEdgeMask(document, (edge) => edge.coast || (settings.drawOceanEffectsInLakes && edge.lakeShore), sizeMultiplier);
                    const kernel = NortantisClient.ImageHelperPort.createPositiveSincKernel(Math.max(1, Math.trunc(settings.oceanWavesLevel * sizeMultiplier)), 1 / Math.max(1e-9, sizeMultiplier));
                    const scale = settings.constants.coastlineShadingScale * NortantisClient.convolutionScale(settings.oceanWavesLevel, sizeMultiplier) * NortantisClient.coastlineStrokeCompensation(sizeMultiplier);
                    waveMask = NortantisClient.ImageHelperPort.convolveGrayscaleThenScale(coast, kernel, scale);
                }
                else if (settings.oceanWavesType === 'ConcentricWaves' || settings.oceanWavesType === 'FadingConcentricWaves') {
                    waveMask = this.createConcentricWavesMask(document);
                }
                if (waveMask) {
                    const clipped = this.clipMaskTo(waveMask, allowed);
                    NortantisClient.ImageHelperPort.applyColorMask(target.context, clipped, settings.oceanWavesColor);
                    if (oceanForIcons)
                        NortantisClient.ImageHelperPort.applyColorMask(oceanForIcons.context, clipped, settings.oceanWavesColor);
                }
            }
            if (settings.oceanShadingLevel > 0) {
                const coast = this.createEdgeMask(document, (edge) => edge.coast || (settings.drawOceanEffectsInLakes && edge.lakeShore), sizeMultiplier);
                const scale = settings.constants.coastlineShadingScale * NortantisClient.convolutionScale(settings.oceanShadingLevel, sizeMultiplier) * NortantisClient.coastlineStrokeCompensation(sizeMultiplier);
                const shading = NortantisClient.ImageHelperPort.blurAndScale(coast, Math.trunc(settings.oceanShadingLevel * sizeMultiplier), scale);
                const clipped = this.clipMaskTo(shading, allowed);
                NortantisClient.ImageHelperPort.applyColorMask(target.context, clipped, settings.oceanShadingColor);
                if (oceanForIcons)
                    NortantisClient.ImageHelperPort.applyColorMask(oceanForIcons.context, clipped, settings.oceanShadingColor);
            }
        }
        createConcentricWavesMask(document) {
            const settings = document.settings;
            const mask = new NortantisClient.RasterImage(settings.interiorWidth, settings.interiorHeight);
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
                for (const edge of coast)
                    NortantisClient.StrokePort.drawPolyline(mask.context, edge.points);
                mask.context.strokeStyle = '#000';
                mask.context.lineWidth = Math.max(0.01, width - lineWidth);
                for (const edge of coast)
                    NortantisClient.StrokePort.drawPolyline(mask.context, edge.points);
            }
            return mask;
        }
        drawCoastline(context, document) {
            const settings = document.settings;
            context.save();
            context.strokeStyle = NortantisClient.StrokePort.rgbaCss(settings.coastlineColor);
            context.lineWidth = Math.max(1, settings.coastlineWidth * settings.constants.sizeMultiplier);
            context.lineCap = 'round';
            context.lineJoin = 'round';
            for (const edge of document.edges.values())
                if ((edge.coast || edge.lakeShore) && edge.points.length >= 2)
                    NortantisClient.StrokePort.drawPolyline(context, edge.points);
            context.restore();
        }
        createEdgeMask(document, predicate, width) {
            const settings = document.settings;
            const mask = new NortantisClient.RasterImage(settings.interiorWidth, settings.interiorHeight);
            mask.context.strokeStyle = '#fff';
            mask.context.lineWidth = Math.max(1, width);
            mask.context.lineCap = 'round';
            mask.context.lineJoin = 'round';
            for (const edge of document.edges.values())
                if (predicate(edge) && edge.points.length >= 2)
                    NortantisClient.StrokePort.drawPolyline(mask.context, edge.points);
            return mask;
        }
        clipMaskTo(mask, allowedMask) {
            return NortantisClient.ImageHelperPort.multiplyMask(mask, allowedMask);
        }
        applyPostEffects(output, document) {
            const settings = document.settings;
            // Java's grunge and fraying images are grayscale masks, not colored layers.
            if (settings.drawGrunge && settings.grungeWidth > 0) {
                if (this.images?.grunge)
                    NortantisClient.ImageHelperPort.applyColorMask(output.context, this.images.grunge, settings.frayedBorderColor);
                else
                    this.applyProceduralGrunge(output, settings);
            }
            if (settings.frayedBorder) {
                if (this.images?.frayedBorderBlur)
                    NortantisClient.ImageHelperPort.applyColorMask(output.context, this.images.frayedBorderBlur, settings.frayedBorderColor);
                if (this.images?.frayedBorderMask) {
                    const pixels = output.imageData();
                    const mask = this.images.frayedBorderMask.imageData();
                    for (let y = 0; y < Math.min(output.height, mask.height); y++) {
                        for (let x = 0; x < Math.min(output.width, mask.width); x++) {
                            const offset = (y * output.width + x) * 4;
                            pixels.data[offset + 3] = Math.min(pixels.data[offset + 3], 255 - NortantisClient.ImageHelperPort.gray(mask.data, (y * mask.width + x) * 4));
                        }
                    }
                    output.putImageData(pixels);
                }
            }
        }
        applyProceduralGrunge(output, settings) {
            const context = output.context;
            const key = `grunge:${settings.backgroundRandomSeed}`;
            let tile = this.textureTiles.get(key);
            if (!tile) {
                tile = new NortantisClient.RasterImage(128, 128);
                const data = tile.context.createImageData(tile.width, tile.height);
                const random = new NortantisClient.JavaRandom(BigInt(settings.backgroundRandomSeed || '1') ^ 0x9e3779b97f4a7c15n);
                for (let pixel = 0; pixel < tile.width * tile.height; pixel += 1) {
                    const offset = pixel * 4;
                    const speck = random.nextDouble();
                    const shade = 80 + Math.round(random.nextDouble() * 95);
                    data.data[offset] = shade;
                    data.data[offset + 1] = shade;
                    data.data[offset + 2] = shade;
                    data.data[offset + 3] = speck > 0.965 ? 115 : speck > 0.82 ? 30 : 8;
                }
                tile.context.putImageData(data, 0, 0);
                this.textureTiles.set(key, tile);
            }
            context.save();
            context.globalCompositeOperation = 'multiply';
            const pattern = context.createPattern(tile.canvas, 'repeat');
            if (pattern) {
                context.globalAlpha = 0.13;
                context.fillStyle = pattern;
                context.fillRect(0, 0, output.width, output.height);
            }
            context.globalCompositeOperation = 'source-over';
            context.globalAlpha = 1;
            const edgeWidth = Math.max(16, Math.min(Math.min(output.width, output.height) * 0.18, settings.grungeWidth * Math.max(0.12, settings.resolution * 0.22)));
            const edgeColor = 'rgba(72,48,28,0.20)';
            const transparent = 'rgba(72,48,28,0)';
            const top = context.createLinearGradient(0, 0, 0, edgeWidth);
            top.addColorStop(0, edgeColor);
            top.addColorStop(1, transparent);
            context.fillStyle = top;
            context.fillRect(0, 0, output.width, edgeWidth);
            const bottom = context.createLinearGradient(0, output.height, 0, output.height - edgeWidth);
            bottom.addColorStop(0, edgeColor);
            bottom.addColorStop(1, transparent);
            context.fillStyle = bottom;
            context.fillRect(0, output.height - edgeWidth, output.width, edgeWidth);
            const left = context.createLinearGradient(0, 0, edgeWidth, 0);
            left.addColorStop(0, edgeColor);
            left.addColorStop(1, transparent);
            context.fillStyle = left;
            context.fillRect(0, 0, edgeWidth, output.height);
            const right = context.createLinearGradient(output.width, 0, output.width - edgeWidth, 0);
            right.addColorStop(0, edgeColor);
            right.addColorStop(1, transparent);
            context.fillStyle = right;
            context.fillRect(output.width - edgeWidth, 0, edgeWidth, output.height);
            context.restore();
        }
    }
    NortantisClient.ClientMapCreator = ClientMapCreator;
})(NortantisClient || (NortantisClient = {}));
var NortantisClient;
(function (NortantisClient) {
    class PixiCompositor {
        host;
        logger;
        root;
        app = null;
        initialization;
        layers = new Map();
        mapSprite = null;
        currentTexture = null;
        currentCanvas = null;
        constructor(host, logger) {
            this.host = host;
            this.logger = logger;
            this.root = document.createElement('div');
            this.root.className = 'nortantis-client-renderer';
            host.append(this.root);
            this.initialization = this.initialize().catch(error => {
                this.root.hidden = true;
                this.logger?.('PIXI_RENDERER_LOGGING', 'initialize:error', { error: String(error) });
            });
        }
        async initialize() {
            const PIXI = window.PIXI;
            if (!PIXI?.Application) {
                this.logger?.('PIXI_RENDERER_LOGGING', 'unavailable', {});
                return;
            }
            this.app = new PIXI.Application();
            await this.app.init({
                width: Math.max(1, this.host.clientWidth || 1),
                height: Math.max(1, this.host.clientHeight || 1),
                antialias: true,
                autoDensity: true,
                backgroundAlpha: 0,
                preference: 'webgl'
            });
            this.root.replaceChildren(this.app.canvas);
            for (const name of NortantisClient.JAVA_RENDER_LAYER_ORDER) {
                const container = new PIXI.Container();
                container.label = name;
                this.layers.set(name, container);
                this.app.stage.addChild(container);
            }
            this.mapSprite = new PIXI.Sprite();
            this.layers.get('background')?.addChild(this.mapSprite);
            this.logger?.('PIXI_RENDERER_LOGGING', 'ready', { renderer: this.app.renderer?.type || 'webgl' });
        }
        ready() { return this.initialization; }
        isReady() { return Boolean(this.app?.renderer && this.mapSprite); }
        getLayer(name) { return this.layers.get(name) || null; }
        async setCanvas(canvas) {
            await this.initialization;
            if (!this.app?.renderer)
                return;
            const PIXI = window.PIXI;
            if (!PIXI?.Texture)
                return;
            if (this.app.renderer.width !== canvas.width || this.app.renderer.height !== canvas.height)
                this.app.renderer.resize(canvas.width, canvas.height);
            if (this.currentCanvas === canvas && this.currentTexture) {
                this.currentTexture.source.resize(canvas.width, canvas.height);
                this.currentTexture.source.update();
            }
            else {
                const previous = this.currentTexture;
                this.currentTexture = new PIXI.Texture({ source: new PIXI.CanvasSource({ resource: canvas }) });
                this.currentCanvas = canvas;
                this.mapSprite.texture = this.currentTexture;
                previous?.destroy?.(true);
            }
            this.mapSprite.position.set(0, 0);
            this.mapSprite.width = canvas.width;
            this.mapSprite.height = canvas.height;
            this.root.style.width = `${canvas.width}px`;
            this.root.style.height = `${canvas.height}px`;
            this.logger?.('PIXI_RENDERER_LOGGING', 'texture:replace', { width: canvas.width, height: canvas.height });
        }
        clear() {
            this.currentTexture?.destroy?.(true);
            this.currentTexture = null;
            this.currentCanvas = null;
            if (this.mapSprite)
                this.mapSprite.texture = window.PIXI?.Texture?.EMPTY;
            for (const [name, layer] of this.layers) {
                if (name === 'background' || name === 'overlay')
                    continue;
                layer.removeChildren?.();
            }
        }
    }
    NortantisClient.PixiCompositor = PixiCompositor;
})(NortantisClient || (NortantisClient = {}));
var NortantisClient;
(function (NortantisClient) {
    class BrushGhostController {
        compositor;
        logger;
        graphics = null;
        metadata = null;
        mapWidth = 0;
        ready = false;
        constructor(compositor, logger) {
            this.compositor = compositor;
            this.logger = logger;
        }
        async initialize() {
            await this.compositor.ready();
            const PIXI = window.PIXI;
            if (!PIXI?.Graphics)
                return;
            this.graphics = new PIXI.Graphics();
            this.compositor.getLayer('overlay')?.addChild(this.graphics);
            this.ready = true;
        }
        setMetadata(metadata) {
            this.metadata = metadata;
        }
        setMapSize(width) {
            this.mapWidth = width;
        }
        clear() {
            this.graphics?.clear?.();
        }
        render(payload) {
            if (!this.ready || !this.graphics || !this.metadata)
                return;
            const metadata = this.metadata;
            const previewWidth = this.mapWidth || Number(metadata.previewWidth || 0);
            const previewHeight = Number(metadata.previewHeight || previewWidth);
            const projectWidth = Number(metadata.width || 0);
            const projectHeight = Number(metadata.height || projectWidth);
            if (!previewWidth || !previewHeight || !projectWidth || !projectHeight)
                return;
            // Exactly the same project->preview transform the legacy SVG brush used.
            const projectToPreview = (point) => ({
                x: (point.x / projectWidth) * previewWidth,
                y: (point.y / projectHeight) * previewHeight
            });
            const center = projectToPreview(payload.projectPoint);
            const radius = (payload.radius / projectWidth) * previewWidth;
            this.graphics.clear();
            // Deliberately no Voronoi/piece fill. Patch 2/3 produced the triangular ghost by filling those pieces.
            this.graphics.circle(center.x, center.y, radius);
            this.graphics.fill({ color: 0xffe9a9, alpha: 0.055 });
            this.graphics.stroke({ color: 0xffe9a9, alpha: 0.98, width: 2.0 });
            for (const edge of payload.edges || []) {
                const points = edge.points.map(([x, y]) => projectToPreview({ x, y }));
                const first = points[0];
                if (!first || points.length < 2)
                    continue;
                this.graphics.moveTo(first.x, first.y);
                for (let index = 1; index < points.length; index += 1) {
                    const point = points[index];
                    if (point)
                        this.graphics.lineTo(point.x, point.y);
                }
                this.graphics.stroke({
                    color: edge.internal ? 0xffe9a9 : 0xfff4c4,
                    alpha: edge.internal ? 0.28 : 0.96,
                    width: edge.internal ? 0.8 : 2.2
                });
            }
            this.logger?.('BRUSH_GHOST_LOGGING', 'render', {
                tool: payload.tool,
                mode: payload.mode,
                radius,
                edgeCount: payload.edges?.length || 0
            });
        }
    }
    NortantisClient.BrushGhostController = BrushGhostController;
})(NortantisClient || (NortantisClient = {}));
var NortantisClient;
(function (NortantisClient) {
    // The same compiled bundle runs in a dedicated worker. No DOM/Pixi dependency there.
    function startRenderWorker() {
        const scope = globalThis;
        const document = new NortantisClient.RendererDocument();
        const creator = new NortantisClient.ClientMapCreator(null);
        let sequence = 0;
        let renderedSequence = 0;
        let busy = false;
        let scheduled = false;
        let ready = false;
        let renderRequested = false;
        let commands = Promise.resolve();
        const schedule = () => {
            if (scheduled || busy || !ready || !renderRequested)
                return;
            scheduled = true;
            setTimeout(async () => {
                scheduled = false;
                if (!renderRequested)
                    return;
                renderRequested = false;
                busy = true;
                const frameSequence = sequence;
                const started = performance.now();
                try {
                    const image = await creator.render(document);
                    if (frameSequence === sequence) {
                        const bitmap = image.canvas.transferToImageBitmap();
                        scope.postMessage({ type: 'frame', sequence: frameSequence, bitmap, durationMs: performance.now() - started }, [bitmap]);
                        renderedSequence = frameSequence;
                    }
                }
                catch (error) {
                    ready = false;
                    scope.postMessage({ type: 'error', error: String(error) });
                }
                finally {
                    busy = false;
                    if (renderRequested)
                        schedule();
                }
            }, 0);
        };
        scope.onmessage = (event) => {
            const message = event.data;
            // Mark an in-flight render stale immediately, even while image decoding is pending.
            sequence = message.sequence;
            commands = commands.then(async () => {
                if (message.type === 'load') {
                    ready = false;
                    document.load(message.model);
                    try {
                        await creator.loadImages(message.model.images);
                        const base = new NortantisClient.RasterImage(message.base.width, message.base.height);
                        base.context.drawImage(message.base, 0, 0);
                        await creator.setFallbackMap(base.canvas);
                    }
                    finally {
                        message.base.close();
                    }
                    ready = true;
                }
                else if (message.type === 'operation') {
                    document.applyLocalOperation(message.operation);
                    if (message.render !== false)
                        renderRequested = true;
                }
                else if (message.type === 'render')
                    renderRequested = true;
                else if (message.type === 'delta') {
                    document.mergeDelta(message.delta);
                    renderRequested = true;
                }
                else if (message.type === 'reconcile') {
                    document.reconcileDelta(message.delta, message.operations);
                    renderRequested = true;
                }
                else if (message.type === 'replay') {
                    document.load(message.model);
                    for (const operation of message.operations)
                        document.applyLocalOperation(operation);
                    renderRequested = true;
                }
                if (message.type === 'load')
                    renderRequested = true;
                schedule();
            }).catch(error => {
                ready = false;
                scope.postMessage({ type: 'error', error: String(error) });
            });
        };
    }
    NortantisClient.startRenderWorker = startRenderWorker;
    class RenderWorkerClient {
        worker;
        sequence = 0;
        presentedSequence = 0;
        disposed = false;
        waiters = [];
        constructor(url, onFrame, onError) {
            this.worker = new Worker(url);
            this.worker.onmessage = event => {
                const message = event.data;
                if (message.type === 'frame') {
                    if (this.disposed || message.sequence <= this.presentedSequence) {
                        message.bitmap.close();
                        return;
                    }
                    this.presentedSequence = message.sequence;
                    try {
                        onFrame(message.bitmap, message.durationMs);
                    }
                    finally {
                        message.bitmap.close();
                    }
                    this.waiters = this.waiters.filter(waiter => {
                        if (waiter.sequence > message.sequence)
                            return true;
                        waiter.resolve();
                        return false;
                    });
                }
                else if (message.type === 'error')
                    fail(new Error(message.error));
            };
            const fail = (error) => {
                if (this.disposed)
                    return;
                this.dispose(error);
                onError(error);
            };
            this.worker.onerror = event => fail(new Error(event.message || 'Client render worker failed'));
            this.worker.onmessageerror = () => fail(new Error('Invalid client render worker response'));
        }
        async load(model, canvas) {
            const base = await createImageBitmap(canvas);
            if (this.disposed) {
                base.close();
                throw new Error('Renderer disposed');
            }
            const sequence = ++this.sequence;
            const complete = new Promise((resolve, reject) => this.waiters.push({ sequence, resolve, reject }));
            this.worker.postMessage({ type: 'load', model, base, sequence }, [base]);
            return complete;
        }
        post(command) {
            if (this.disposed)
                return Promise.reject(new Error('Renderer disposed'));
            const sequence = ++this.sequence;
            const complete = new Promise((resolve, reject) => this.waiters.push({ sequence, resolve, reject }));
            this.worker.postMessage({ ...command, sequence });
            return complete;
        }
        postState(command) {
            if (this.disposed)
                return;
            const sequence = ++this.sequence;
            this.worker.postMessage({ ...command, sequence });
        }
        dispose(error = new Error('Renderer disposed')) {
            this.disposed = true;
            this.worker.terminate();
            for (const waiter of this.waiters)
                waiter.reject(error);
            this.waiters = [];
        }
    }
    NortantisClient.RenderWorkerClient = RenderWorkerClient;
})(NortantisClient || (NortantisClient = {}));
var NortantisClient;
(function (NortantisClient) {
    const workerUrl = typeof document === 'undefined' ? '' : document.currentScript?.src || '/editor/nortantis-client-renderer.js';
    class NortantisClientRenderer {
        options;
        compositor;
        document = new NortantisClient.RendererDocument();
        journal = new NortantisClient.OperationJournal();
        mapCreator;
        brushGhost;
        logger;
        sessionId = null;
        projectName = '';
        modelReady = false;
        renderQueue = Promise.resolve();
        worker = null;
        generation = 0;
        refreshController = null;
        pendingCenters = new Set();
        renderScheduled = false;
        transientOperations = [];
        baselineModel = null;
        frameReady = Promise.resolve();
        deferredRenderTimer = null;
        deferredRenderWaiters = [];
        constructor(options) {
            this.options = options;
            this.logger = options.log || null;
            this.compositor = new NortantisClient.PixiCompositor(options.mapSurface, this.logger);
            this.mapCreator = new NortantisClient.ClientMapCreator(this.logger);
            this.brushGhost = new NortantisClient.BrushGhostController(this.compositor, this.logger);
            void this.brushGhost.initialize();
        }
        setSession(session) {
            if (this.sessionId !== session.sessionId) {
                this.clear();
                this.document.settings = null;
                this.document.centers.clear();
                this.document.edges.clear();
                this.journal.clear();
            }
            this.sessionId = session.sessionId;
            this.projectName = session.projectName || '';
        }
        setMetadata(metadata) {
            this.document.metadata = metadata;
            this.brushGhost.setMetadata(metadata);
        }
        setTopology(_topology) {
            // RendererDocument owns the authoritative topology; this hook remains for editor compatibility.
        }
        async loadRenderModel(model) {
            const started = performance.now();
            const generation = this.generation;
            this.document.load(model);
            this.baselineModel = structuredClone(model);
            this.transientOperations = [];
            if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function') {
                this.worker?.dispose();
                this.worker = new NortantisClient.RenderWorkerClient(workerUrl, (bitmap, durationMs) => {
                    if (generation !== this.generation)
                        return;
                    this.present(bitmap);
                    this.logger?.('CLIENT_MAP_CREATOR_LOGGING', 'worker:frame', { durationMs: Math.round(durationMs) });
                }, error => {
                    if (generation !== this.generation)
                        return;
                    this.modelReady = false;
                    this.worker = null;
                    this.logger?.('CLIENT_RENDERER_LOGGING', 'worker:error', { error: String(error) });
                });
                await this.worker.load(model, this.options.mapCanvas);
                if (generation === this.generation)
                    this.modelReady = true;
                return;
            }
            await this.mapCreator.loadImages(model.images);
            await this.mapCreator.setFallbackMap(this.options.mapCanvas);
            if (generation !== this.generation)
                return;
            this.modelReady = true;
            await this.renderNow();
            this.logger?.('CLIENT_RENDERER_LOGGING', 'model:loaded', {
                sessionId: this.sessionId,
                projectName: this.projectName,
                revision: this.document.revision,
                centerCount: this.document.centers.size,
                edgeCount: this.document.edges.size,
                durationMs: Math.round(performance.now() - started)
            });
        }
        isRenderModelReady() {
            return this.modelReady;
        }
        async syncBaseMapFromCanvas(canvas) {
            await this.mapCreator.setFallbackMap(canvas);
            await this.compositor.setCanvas(canvas);
            this.brushGhost.setMapSize(canvas.width);
        }
        prepareOperation(operation) {
            return this.modelReady ? this.document.prepareOperation(operation) : structuredClone(operation);
        }
        getEditorTopology() {
            return this.modelReady ? this.document.editorTopologyPolygons() : [];
        }
        regionAtProjectPoint(x, y) {
            return this.modelReady ? this.document.regionAtProjectPoint(x, y) : null;
        }
        textAtProjectPoint(x, y) {
            return this.modelReady ? this.document.textAtProjectPoint(x, y) : null;
        }
        exportRenderModel() {
            return this.modelReady ? this.document.toRenderModel() : null;
        }
        async whenIdle() {
            await this.frameReady.catch(() => { });
            await this.renderQueue.catch(() => { });
        }
        async exportImageBase64(format = 'png', quality = 0.92) {
            await this.whenIdle();
            const canvas = this.options.mapCanvas;
            if (!canvas.width || !canvas.height)
                return '';
            const mime = format === 'png' ? 'image/png' : 'image/jpeg';
            const blob = await new Promise(resolve => canvas.toBlob(resolve, mime, quality));
            if (!blob)
                return '';
            const bytes = new Uint8Array(await blob.arrayBuffer());
            let binary = '';
            const chunk = 0x8000;
            for (let offset = 0; offset < bytes.length; offset += chunk)
                binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
            return btoa(binary);
        }
        recordOperation(operation) {
            if (operation.type === 'terrain.stroke') {
                this.transientOperations = this.transientOperations.filter((entry) => entry.type !== 'terrain.brush');
            }
            this.journal.record(operation);
            this.frameReady = this.applyPreviewOperation(operation);
            return this.frameReady;
        }
        previewOperation(operation) {
            if (operation.type === 'terrain.brush') {
                this.transientOperations.push(structuredClone(operation));
                if (this.transientOperations.length > 512)
                    this.transientOperations.splice(0, this.transientOperations.length - 512);
            }
            this.frameReady = this.applyPreviewOperation(operation);
            return this.frameReady;
        }
        replayOperations(operations) {
            if (!this.modelReady || !this.baselineModel)
                return Promise.resolve();
            const baseline = structuredClone(this.baselineModel);
            this.document.load(baseline);
            this.journal.clear();
            for (const operation of operations) {
                this.journal.record(operation);
                this.document.applyLocalOperation(operation);
            }
            this.transientOperations = [];
            if (this.worker) {
                this.frameReady = this.worker.post({ type: 'replay', model: baseline, operations });
                return this.frameReady;
            }
            this.pendingCenters = new Set(this.document.centers.keys());
            this.enqueueRender(this.pendingCenters, 'history:replay');
            this.frameReady = this.renderQueue;
            return this.frameReady;
        }
        rebase() {
            if (!this.modelReady)
                return;
            this.baselineModel = structuredClone(this.document.toRenderModel());
            this.journal.clear();
            this.transientOperations = [];
        }
        acknowledgeOperations(revision, operations, delta) {
            this.journal.acknowledge(revision, operations);
            if (delta && this.modelReady) {
                this.journal.pruneThroughRevision(revision);
                const optimisticOperations = [...this.journal.pendingOperations(), ...this.transientOperations.map((entry) => structuredClone(entry))];
                const changed = this.document.reconcileDelta(delta, optimisticOperations);
                this.document.revision = revision;
                if (this.worker) {
                    void this.worker.post({ type: 'reconcile', delta, operations: optimisticOperations });
                    return;
                }
                this.enqueueRender(changed, 'operation:authoritative-delta');
            }
        }
        discardPendingOperations(operations) {
            this.journal.discard(operations);
        }
        renderBrushGhost(payload) {
            this.brushGhost.render(payload);
        }
        clearBrushGhost() {
            this.brushGhost.clear();
        }
        async refreshFromServer() {
            // Kept as a compatibility method for older editor.js builds. No network/runtime server is involved.
            return this.modelReady;
        }
        clear() {
            this.generation++;
            this.refreshController?.abort();
            this.worker?.dispose();
            this.worker = null;
            this.pendingCenters.clear();
            this.transientOperations = [];
            this.baselineModel = null;
            this.modelReady = false;
            if (this.deferredRenderTimer != null)
                clearTimeout(this.deferredRenderTimer);
            this.deferredRenderTimer = null;
            for (const waiter of this.deferredRenderWaiters)
                waiter.resolve();
            this.deferredRenderWaiters = [];
            this.frameReady = Promise.resolve();
            this.journal.clear();
            this.brushGhost.clear();
            this.compositor.clear();
        }
        applyPreviewOperation(operation) {
            if (!this.modelReady)
                return Promise.resolve();
            const changed = this.document.applyLocalOperation(operation);
            if (this.worker) {
                if (this.deferFullFrameFor(String(operation.type || ''))) {
                    this.worker.postState({ type: 'operation', operation, render: false });
                    return this.scheduleDeferredFullFrame();
                }
                return this.worker.post({ type: 'operation', operation });
            }
            this.enqueueRender(changed, 'operation:local');
            return this.renderQueue;
        }
        deferFullFrameFor(type) {
            return type === 'terrain.stroke' || type === 'terrain.brush' || type === 'region.paint' || type === 'region.islands.lasso'
                || type === 'region.boundary.draw' || type === 'region.boundary.erase';
        }
        scheduleDeferredFullFrame() {
            const promise = new Promise((resolve, reject) => this.deferredRenderWaiters.push({ resolve, reject }));
            if (this.deferredRenderTimer != null)
                clearTimeout(this.deferredRenderTimer);
            this.deferredRenderTimer = setTimeout(() => {
                this.deferredRenderTimer = null;
                const waiters = this.deferredRenderWaiters;
                this.deferredRenderWaiters = [];
                const worker = this.worker;
                if (!worker) {
                    for (const waiter of waiters)
                        waiter.resolve();
                    return;
                }
                const started = performance.now();
                void worker.post({ type: 'render' }).then(() => {
                    this.logger?.('CLIENT_MAP_CREATOR_LOGGING', 'deferred:frame', { durationMs: Math.round((performance.now() - started) * 10) / 10, coalescedOperationCount: waiters.length });
                    for (const waiter of waiters)
                        waiter.resolve();
                }).catch(error => { for (const waiter of waiters)
                    waiter.reject(error); });
            }, 900);
            return promise;
        }
        enqueueRender(changed, reason) {
            for (const id of changed)
                this.pendingCenters.add(id);
            if (this.renderScheduled)
                return;
            this.renderScheduled = true;
            const generation = this.generation;
            this.renderQueue = this.renderQueue
                .catch(() => { })
                .then(async () => {
                await new Promise(resolve => requestAnimationFrame(() => resolve()));
                this.renderScheduled = false;
                if (generation !== this.generation)
                    return;
                const centers = this.pendingCenters;
                this.pendingCenters = new Set();
                const started = performance.now();
                await this.renderNow(centers);
                this.logger?.('CLIENT_RENDERER_LOGGING', reason, {
                    changedCenterCount: changed.size,
                    durationMs: Math.round(performance.now() - started)
                });
            }).catch(error => {
                this.modelReady = false;
                this.logger?.('CLIENT_RENDERER_LOGGING', 'render:error', { error: String(error) });
            });
        }
        async renderNow(changed) {
            if (!this.modelReady)
                return;
            const generation = this.generation;
            const rendered = await this.mapCreator.render(this.document, changed);
            if (generation !== this.generation)
                return;
            this.present(rendered.canvas);
        }
        present(rendered) {
            const mapCanvas = this.options.mapCanvas;
            if (mapCanvas.width !== rendered.width || mapCanvas.height !== rendered.height) {
                mapCanvas.width = rendered.width;
                mapCanvas.height = rendered.height;
            }
            const context = mapCanvas.getContext('2d');
            context?.clearRect(0, 0, mapCanvas.width, mapCanvas.height);
            context?.drawImage(rendered, 0, 0);
            void this.compositor.setCanvas(mapCanvas);
            this.brushGhost.setMapSize(rendered.width);
        }
    }
    NortantisClient.NortantisClientRenderer = NortantisClientRenderer;
    function createNortantisClientRenderer(options) {
        return new NortantisClientRenderer(options);
    }
    NortantisClient.createNortantisClientRenderer = createNortantisClientRenderer;
})(NortantisClient || (NortantisClient = {}));
if (typeof window === 'undefined')
    NortantisClient.startRenderWorker();
else
    window.NortantisClientRenderer = {
        createNortantisClientRenderer: NortantisClient.createNortantisClientRenderer,
        NortantisClientRenderer: NortantisClient.NortantisClientRenderer,
        JAVA_RENDER_LAYER_ORDER: NortantisClient.JAVA_RENDER_LAYER_ORDER,
        ProjectRuntime: NortantisClient.ProjectRuntime
    };
