(() => {
	'use strict';

	const FALLBACK_LOCALE = 'ru';
	const THEME_STORAGE_KEY = 'dungeon-overlord-theme';
	const EMPTY_LABELS = { phases: {}, textTypes: {}, statuses: {}, errors: {} };
	const ALWAYS_AVAILABLE_TOOLS = new Set(['projects', 'support', 'about']);
	const REGION_COLORS = [
		'#8f3b3b',
		'#b85c4a',
		'#c47a3a',
		'#b9945d',
		'#d0a85c',
		'#8a8f4a',
		'#4f7a55',
		'#3e7a70',
		'#3f6f8f',
		'#4d5e91',
		'#65558f',
		'#80558a',
		'#99586e',
		'#7a5a48',
		'#6e6e62',
		'#a88b72'
	];
	const FALLBACK_TEXT_STYLES = {
		Title: { fontFamily: 'Georgia', size: 54, weight: 700, italic: false, boldBackground: true },
		Region: { fontFamily: 'Georgia', size: 38, weight: 700, italic: false, boldBackground: true },
		Mountain_range: {
			fontFamily: 'Georgia',
			size: 32,
			weight: 400,
			italic: true,
			boldBackground: false
		},
		Other_mountains: {
			fontFamily: 'Georgia',
			size: 24,
			weight: 400,
			italic: true,
			boldBackground: false
		},
		City: { fontFamily: 'Georgia', size: 22, weight: 700, italic: false, boldBackground: false },
		Lake: { fontFamily: 'Georgia', size: 22, weight: 400, italic: true, boldBackground: false },
		River: { fontFamily: 'Georgia', size: 22, weight: 400, italic: true, boldBackground: false }
	};
	const dictionaryCache = new Map();
	let localeRequestId = 0;

	const state = {
		labels: EMPTY_LABELS,
		locale: '',
		host: {
			projects: [],
			selectedProjectId: null,
			storage: null,
			loading: false,
			saving: false,
			exporting: false,
			statusCode: '',
			errorCode: '',
			sourceCodeURL: '',
			supportEmail: '',
			backUrl: '/hub'
		},
		sessionId: null,
		projectName: '',
		projectDocument: null,
		metadata: null,
		runtimeLogging: {},
		activeTool: 'projects',
		scale: 1,
		panX: 0,
		panY: 0,
		hasFit: false,
		space: false,
		panning: false,
		drawing: false,
		lastX: 0,
		lastY: 0,
		terrainMode: 'land',
		terrainRadius: 48,
		boundaryRadius: 36,
		boundaryPoints: [],
		provinceMode: 'paint',
		regionColor: '#b9945d',
		regionHue: 36,
		regionSaturation: 50,
		regionBrightness: 73,
		lineType: 'road',
		lineMode: 'draw',
		lineRadius: 24,
		lineWidth: 3,
		linePoints: [],
		pathPreviewPoints: [],
		pathPreviewPolygons: [],
		pathPreviewEdges: [],
		selectedText: null,
		draggingText: false,
		textDragPoint: null,
		iconMode: 'place',
		iconAssets: null,
		iconsLoading: false,
		selectedAsset: null,
		treeDensity: 5,
		treeRadius: 48,
		cursorPoint: null,
		brushPolygons: [],
		brushEdges: [],
		topology: null,
		topologySessionId: null,
		topologyLoading: false,
		terrainGesture: null,
		terrainOptimisticCommits: new Map(),
		iconGesture: null,
		optimisticCells: new Map(),
		optimisticTokenCounter: 0,
		editPending: false,
		operationQueue: [],
		operationIdleResolvers: [],
		localPreviewOperations: [],
		localOperationCounter: 0,
		clientRenderer: null,
		clientRenderReady: false,
		clientRenderLoading: false,
		serverRevision: 0,
		renderedRevision: 0,
		canonicalRenderPending: false,
		canonicalRenderRequested: false,
		iconPreviewCache: new Map(),
		canUndo: false,
		canRedo: false,
		historyPending: false,
		clientHistory: [],
		clientRedo: [],
		historyGroup: null,
		historyCounter: 0,
		dirty: false,
		generationBlank: false,
		allowNextProjectOpen: false,
		previewVersion: 0,
		projectPreviewData: {},
		deleteProjectCandidate: null,
		renameProjectCandidate: null,
		lastHostStatus: '',
		loadingProgress: 0,
		loadingStartedAt: 0,
		loadingCycle: 0,
		loadingHideTimer: 0,
		exportPreparing: false,
		exportHostStarted: false,
		workspaceRequestId: 0
	};
	let brushSelectionTimer = 0;
	let brushSelectionVersion = 0;
	let brushSelectionPending = false;
	let queuedBrushSelection = null;
	let pathPreviewTimer = 0;
	let pathPreviewVersion = 0;
	let pathPreviewPending = false;
	let queuedPathPreview = null;
	let toastTimer = 0;
	let previewPatchQueue = Promise.resolve();
	let overlayRenderFrame = 0;
	let topologyRequestVersion = 0;
	let operationFlushTimer = 0;
	let canonicalRenderTimer = 0;
	const OPERATION_FLUSH_MS = 80;
	const CANONICAL_RENDER_IDLE_MS = 520;
	const MAX_OPERATION_BATCH = 64;
	const MAX_TERRAIN_STROKE_POINTS = 1024;
	const MAX_ICON_STROKE_POINTS = 1024;

	const byId = (id) => document.getElementById(id);

	const CLIENT_LOG_PREFIXES = {
		TOPOLOGY_LOGGING: '[nortantis-client-topology]',
		OPTIMISTIC_RENDER_LOGGING: '[nortantis-client-optimistic]',
		GESTURE_BATCH_LOGGING: '[nortantis-client-gesture]',
		PATCH_PIPELINE_LOGGING: '[nortantis-client-patch]',
		OPERATION_BATCH_LOGGING: '[nortantis-client-operation-batch]',
		CANONICAL_RENDER_LOGGING: '[nortantis-client-canonical-render]'
	};

	const OPERATION_LOGGING_KEYS = {
		'terrain.brush': 'TERRAIN_BRUSH_LOGGING',
		'terrain.stroke': 'TERRAIN_STROKE_LOGGING',
		'region.boundary.draw': 'REGION_BOUNDARY_DRAW_LOGGING',
		'region.boundary.erase': 'REGION_BOUNDARY_ERASE_LOGGING',
		'region.paint': 'REGION_PAINT_OPERATION_LOGGING',
		'region.islands.lasso': 'REGION_ISLANDS_LASSO_LOGGING',
		'text.add': 'TEXT_ADD_LOGGING',
		'text.update': 'TEXT_UPDATE_LOGGING',
		'text.delete': 'TEXT_DELETE_LOGGING',
		'icon.center.set': 'ICON_CENTER_SET_LOGGING',
		'icon.center.clear': 'ICON_CENTER_CLEAR_LOGGING',
		'relief.erase': 'RELIEF_ERASE_LOGGING',
		'relief.erase.stroke': 'RELIEF_ERASE_STROKE_LOGGING',
		'trees.center.set': 'TREES_CENTER_SET_LOGGING',
		'trees.center.clear': 'TREES_CENTER_CLEAR_LOGGING',
		'trees.stroke': 'TREES_STROKE_LOGGING',
		'road.add': 'ROAD_ADD_LOGGING',
		'road.draw': 'ROAD_DRAW_LOGGING',
		'road.erase': 'ROAD_ERASE_LOGGING',
		'river.draw': 'RIVER_DRAW_LOGGING',
		'river.erase': 'RIVER_ERASE_LOGGING'
	};

	function clientLoggingEnabled(key) {
		return Boolean(state.runtimeLogging?.[key] ?? state.metadata?.logging?.[key]);
	}

	function jsonLog(record) {
		try {
			return JSON.stringify(record, (_key, value) => {
				if (typeof value === 'bigint') return value.toString();
				if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack };
				return value;
			});
		} catch (error) {
			return JSON.stringify({ scope: 'client', event: 'log:serialization-error', error: String(error) });
		}
	}

	const noisyClientLogAt = new Map();
	function clientLog(key, event, details = {}) {
		if (!clientLoggingEnabled(key)) return;
		// Pointer-move traces can overwhelm DevTools and become measurable UI work when every
		// logging flag is enabled. Keep operation logs lossless, but sample the two hottest
		// diagnostic streams while retaining their JSON payload and duration fields.
		const noisy = (key === 'TOPOLOGY_LOGGING' && event === 'selection:local')
			|| (key === 'BRUSH_GHOST_LOGGING' && event === 'render');
		if (noisy) {
			const now = performance.now();
			const id = `${key}:${event}`;
			if (now - (noisyClientLogAt.get(id) || 0) < 100) return;
			noisyClientLogAt.set(id, now);
		}
		console.log(jsonLog({ timestamp: new Date().toISOString(), scope: 'client', flag: key, event, ...details }));
	}

	function clientOperationLog(command, event, details = {}) {
		const type = command?.type;
		const key = OPERATION_LOGGING_KEYS[type];
		if (!key || !clientLoggingEnabled(key)) return;
		console.log(jsonLog({ timestamp: new Date().toISOString(), scope: 'operation', type, flag: key, event, operationId: command?.clientOperationId ?? null, ...details }));
	}

	async function loadRuntimeConfig() {
		const startedAt = performance.now();
		try {
			const response = await fetch('/editor/api/config', { cache: 'no-store' });
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			const config = await response.json();
			state.runtimeLogging = config?.logging && typeof config.logging === 'object' ? { ...config.logging } : {};
			if (state.metadata) setSessionMetadata(state.metadata);
			clientLog('PROJECTS_LOGGING', 'config:loaded', { durationMs: Math.round((performance.now() - startedAt) * 10) / 10, runtimeBuild: String(config?.runtimeBuild || 'unknown'), enabledFlagCount: Object.values(state.runtimeLogging).filter(Boolean).length });
		} catch (error) {
			state.runtimeLogging = {};
			console.warn(jsonLog({ timestamp: new Date().toISOString(), scope: 'client', event: 'config:error', durationMs: Math.round((performance.now() - startedAt) * 10) / 10, error: String(error) }));
		}
	}

	function normalizeTheme(value) {
		return value === 'light' ? 'light' : 'dark';
	}

	function readStoredTheme() {
		try {
			return normalizeTheme(localStorage.getItem(THEME_STORAGE_KEY));
		} catch {
			return normalizeTheme(document.documentElement.dataset.theme);
		}
	}

	function renderThemeToggle() {
		const toggle = byId('themeToggle');
		if (!toggle) return;
		const isLight = document.documentElement.dataset.theme === 'light';
		const actionLabel = label(isLight ? 'switchToDark' : 'switchToLight');
		toggle.classList.toggle('light-active', isLight);
		toggle.setAttribute('aria-pressed', String(isLight));
		toggle.setAttribute('aria-label', actionLabel);
		toggle.dataset.tooltip = actionLabel;
	}

	function applyTheme(theme, { persist = true } = {}) {
		const normalized = normalizeTheme(theme);
		document.documentElement.dataset.theme = normalized;
		if (persist) {
			try {
				localStorage.setItem(THEME_STORAGE_KEY, normalized);
			} catch {
				// Storage can be unavailable in private or restricted browsing contexts.
			}
		}
		renderThemeToggle();
	}

	function toggleTheme() {
		const theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
		applyTheme(theme);
		postParent('nortantis:theme-change', { theme });
	}
	const canvas = byId('canvas');
	const mapSurface = byId('mapSurface');
	const map = byId('map');
	const optimisticMap = byId('optimisticMap');
	const overlay = byId('mapOverlay');
	const loading = byId('loading');
	const emptyWorkspace = byId('emptyWorkspace');
	const inlineText = byId('inlineText');

	function iconUse(id) {
		return `<svg aria-hidden="true"><use href="#icon-${id}"></use></svg>`;
	}

	function renderSideFire() {
		const fire = byId('editorSideFire');
		if (fire) fire.replaceChildren();
	}

	renderSideFire();

	function createClientRenderer() {
		if (state.clientRenderer) return state.clientRenderer;
		const factory = window.NortantisClientRenderer?.createNortantisClientRenderer;
		if (typeof factory !== 'function') return null;
		try {
			state.clientRenderer = factory({
				mapSurface,
				mapCanvas: map,
				optimisticCanvas: optimisticMap,
				svgOverlay: overlay,
				log: (flag, event, payload) => clientLog(flag, event, payload)
			});
			state.clientRenderer?.setSession({ sessionId: state.sessionId, projectName: state.projectName });
			if (state.metadata) state.clientRenderer?.setMetadata(state.metadata);
			if (state.topology) state.clientRenderer?.setTopology(state.topology);
			return state.clientRenderer;
		} catch (error) {
			clientLog('CLIENT_RENDERER_LOGGING', 'init:error', { error: String(error) });
			return null;
		}
	}

	function clientRenderer() {
		return state.clientRenderer || createClientRenderer();
	}

	function clientProjectRuntime() {
		return window.NortantisClientRenderer?.ProjectRuntime || null;
	}

	async function loadClientProject(result, { resetView = true } = {}) {
		if (!result?.model) throw new Error('Client project model is unavailable');
		const renderer = clientRenderer();
		if (!renderer) throw new Error('Client renderer is unavailable');
		state.projectDocument = result.raw || null;
		const model = result.model;
		setSessionMetadata(model.metadata || { width: model.settings?.mapWidth, height: model.settings?.mapHeight });
		const width = Math.max(1, Number(model.settings?.mapWidth || model.metadata?.width || 1));
		const height = Math.max(1, Number(model.settings?.mapHeight || model.metadata?.height || width));
		map.width = width;
		map.height = height;
		mapSurface.style.width = `${width}px`;
		mapSurface.style.height = `${height}px`;
		resizeOptimisticMap();
		overlay.setAttribute('width', String(width));
		overlay.setAttribute('height', String(height));
		overlay.setAttribute('viewBox', `0 0 ${width} ${height}`);
		const context = map.getContext('2d');
		if (context) {
			const color = model.settings?.oceanColor || [91, 128, 143, 255];
			context.fillStyle = `rgba(${color[0]},${color[1]},${color[2]},${(color[3] ?? 255) / 255})`;
			context.fillRect(0, 0, width, height);
		}
		await renderer.loadRenderModel(model);
		state.clientRenderReady = Boolean(renderer.isRenderModelReady?.());
		state.clientRenderLoading = false;
		if (!state.clientRenderReady) throw new Error('Client renderer failed to initialize');
		syncTopologyFromClientRenderer();
		if (resetView || !state.hasFit) fit(); else applyTransform();
		renderOverlay();
		redrawOptimisticMap();
	}

	function syncClientRendererSession() {
		clientRenderer()?.setSession({ sessionId: state.sessionId, projectName: state.projectName });
	}

	function syncClientRendererMetadata() {
		clientRenderer()?.setMetadata(state.metadata);
	}

	function syncClientRendererTopology() {
		clientRenderer()?.setTopology(state.topology);
	}

	function syncClientRendererBaseMap() {
		if (!map.width || !map.height) return;
		clientRenderer()?.syncBaseMapFromCanvas(map);
	}

	function syncTopologyFromClientRenderer() {
		const renderer = clientRenderer();
		if (!state.sessionId || !state.clientRenderReady || !renderer?.getEditorTopology) return false;
		const polygons = renderer.getEditorTopology();
		if (!Array.isArray(polygons) || !polygons.length) return false;
		state.topology = buildTopology(polygons);
		state.topologySessionId = state.sessionId;
		return true;
	}

	async function refreshClientRenderModel(sessionId = state.sessionId) {
		const renderer = clientRenderer();
		if (!renderer || !sessionId || sessionId !== state.sessionId) return false;
		state.clientRenderReady = Boolean(renderer.isRenderModelReady?.());
		if (state.clientRenderReady) syncTopologyFromClientRenderer();
		return state.clientRenderReady;
	}

	function syncClientRendererBrushGhost() {
		const brush = brushFeedback();
		const renderer = clientRenderer();
		if (!renderer) return false;
		if (!brush || !state.cursorPoint) {
			renderer.clearBrushGhost();
			return true;
		}
		renderer.renderBrushGhost({
			tool: state.activeTool,
			mode: brush.mode || state.terrainMode,
			projectPoint: state.cursorPoint,
			radius: brush.radius,
			edges: state.brushEdges,
			polygons: state.brushPolygons
		});
		return true;
	}

	function clearClientRenderer() {
		state.clientRenderRequestId = (state.clientRenderRequestId || 0) + 1;
		state.clientRenderReady = false;
		state.clientRenderLoading = false;
		state.clientRenderer?.clear();
	}

	createClientRenderer();

	function label(key, params = {}) {
		const value = typeof state.labels[key] === 'string' ? state.labels[key] : '';
		return Object.entries(params).reduce(
			(text, [name, replacement]) => text.replaceAll(`{${name}}`, String(replacement)),
			value
		);
	}

	function setLabels(labels) {
		state.labels = {
			...EMPTY_LABELS,
			...(labels || {}),
			phases: { ...(labels?.phases || {}) },
			textTypes: { ...(labels?.textTypes || {}) },
			statuses: { ...(labels?.statuses || {}) },
			errors: { ...(labels?.errors || {}) }
		};
		document.title = label('documentTitle');
		document.querySelectorAll('[data-label]').forEach((element) => {
			element.textContent = label(element.dataset.label);
		});
		document.querySelectorAll('[data-label-placeholder]').forEach((element) => {
			element.placeholder = label(element.dataset.labelPlaceholder);
		});
		document.querySelectorAll('[data-label-aria]').forEach((element) => {
			element.setAttribute('aria-label', label(element.dataset.labelAria));
		});
		const toolLabels = {
			projects: 'projects',
			generation: 'generation',
			terrain: 'terrain',
			provinces: 'provinces',
			lines: 'lines',
			text: 'text',
			icons: 'icons',
			support: 'support',
			about: 'about'
		};
		document.querySelectorAll('[data-tool-button]').forEach((button) => {
			const text = label(toolLabels[button.dataset.toolButton]);
			button.dataset.tooltip = text;
			button.setAttribute('aria-label', text);
		});
		byId('saveProject').dataset.tooltip = label('save');
		byId('saveProject').setAttribute('aria-label', label('save'));
		byId('exportProject').dataset.tooltip = label('export');
		byId('exportProject').setAttribute('aria-label', label('export'));
		byId('backLink').dataset.tooltip = label('back');
		byId('backLink').setAttribute('aria-label', label('back'));
		[
			['undoEdit', 'undo'],
			['redoEdit', 'redo'],
			['zoomOut', 'zoomOut'],
			['fitMap', 'fitMap'],
			['zoomIn', 'zoomIn']
		].forEach(([id, key]) => {
			const control = byId(id);
			if (!control) return;
			control.dataset.tooltip = label(key);
			control.setAttribute('aria-label', label(key));
		});
		renderThemeToggle();
		byId('regionColorTrigger')?.setAttribute('aria-label', label('regionColor'));
		const createButton = byId('createProjectForm').querySelector('button');
		createButton.dataset.tooltip = label('create');
		createButton.setAttribute('aria-label', label('create'));
		if (state.deleteProjectCandidate) {
			byId('deleteProjectMessage').textContent = label('deleteProjectConfirmation', {
				name: state.deleteProjectCandidate.name
			});
		}
		if (state.renameProjectCandidate) {
			byId('renameProjectName').value = state.renameProjectCandidate.name;
		}
		fillTextTypes();
		renderRegionPalette();
		setRegionColor(state.regionColor);
		renderHostState();
	}

	function clampRegionColorValue(value, min, max) {
		return Math.min(max, Math.max(min, Number(value) || 0));
	}

	function normalizeRegionColor(color) {
		const raw = String(color || '').trim();
		const shortMatch = raw.match(/^#?([0-9a-f]{3})$/i);
		if (shortMatch) {
			const [r, g, b] = shortMatch[1];
			return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
		}
		const fullMatch = raw.match(/^#?([0-9a-f]{6})$/i);
		return fullMatch ? `#${fullMatch[1].toLowerCase()}` : null;
	}

	function regionHexToHsv(color) {
		const normalized = normalizeRegionColor(color) || '#000000';
		const r = Number.parseInt(normalized.slice(1, 3), 16) / 255;
		const g = Number.parseInt(normalized.slice(3, 5), 16) / 255;
		const b = Number.parseInt(normalized.slice(5, 7), 16) / 255;
		const max = Math.max(r, g, b);
		const min = Math.min(r, g, b);
		const delta = max - min;
		let hue = state.regionHue || 0;
		if (delta > 0) {
			if (max === r) hue = 60 * (((g - b) / delta) % 6);
			else if (max === g) hue = 60 * ((b - r) / delta + 2);
			else hue = 60 * ((r - g) / delta + 4);
		}
		if (hue < 0) hue += 360;
		return { h: hue, s: max === 0 ? 0 : (delta / max) * 100, v: max * 100 };
	}

	function regionHsvToHex(hue, saturation, brightness) {
		const h = ((Number(hue) % 360) + 360) % 360;
		const s = clampRegionColorValue(saturation, 0, 100) / 100;
		const v = clampRegionColorValue(brightness, 0, 100) / 100;
		const chroma = v * s;
		const x = chroma * (1 - Math.abs(((h / 60) % 2) - 1));
		const m = v - chroma;
		let red = 0;
		let green = 0;
		let blue = 0;
		if (h < 60) [red, green, blue] = [chroma, x, 0];
		else if (h < 120) [red, green, blue] = [x, chroma, 0];
		else if (h < 180) [red, green, blue] = [0, chroma, x];
		else if (h < 240) [red, green, blue] = [0, x, chroma];
		else if (h < 300) [red, green, blue] = [x, 0, chroma];
		else [red, green, blue] = [chroma, 0, x];
		return `#${[red, green, blue]
			.map((component) =>
				Math.round((component + m) * 255)
					.toString(16)
					.padStart(2, '0')
			)
			.join('')}`;
	}

	function renderRegionColorControls() {
		const hue = clampRegionColorValue(state.regionHue, 0, 360);
		const saturation = clampRegionColorValue(state.regionSaturation, 0, 100);
		const brightness = clampRegionColorValue(state.regionBrightness, 0, 100);
		const surface = byId('regionColorSurface');
		const surfaceIndicator = byId('regionColorSurfaceIndicator');
		const hueControl = byId('regionColorHue');
		const hueIndicator = byId('regionColorHueIndicator');
		surface?.style.setProperty('--picker-hue', String(hue));
		if (surfaceIndicator) {
			surfaceIndicator.style.left = `${saturation}%`;
			surfaceIndicator.style.top = `${100 - brightness}%`;
			surfaceIndicator.style.setProperty('--picker-color', state.regionColor);
		}
		if (hueControl) {
			hueControl.setAttribute('aria-valuenow', String(Math.round(hue)));
			hueControl.setAttribute('aria-valuetext', `${Math.round(hue)}°`);
		}
		if (hueIndicator) hueIndicator.style.left = `${(hue / 360) * 100}%`;
	}

	function regionColorPickerIsOpen() {
		return byId('regionColorTrigger')?.getAttribute('aria-expanded') === 'true';
	}

	function openRegionColorPicker() {
		byId('regionColorPanel').hidden = false;
		byId('regionColorTrigger').setAttribute('aria-expanded', 'true');
		requestAnimationFrame(() => byId('regionColorSurface')?.focus());
	}

	function closeRegionColorPicker({ restore = false } = {}) {
		byId('regionColorPanel').hidden = true;
		byId('regionColorTrigger').setAttribute('aria-expanded', 'false');
		if (restore) byId('regionColorTrigger').focus();
	}

	function commitRegionColorInput() {
		const color = normalizeRegionColor(byId('regionColorHex').value);
		if (!color) {
			byId('regionColorHex').value = state.regionColor.toUpperCase();
			return false;
		}
		setRegionColor(color);
		return true;
	}

	function setRegionColor(color, { preserveHsv = false } = {}) {
		const normalized = normalizeRegionColor(color);
		if (!normalized) return;
		state.regionColor = normalized;
		if (!preserveHsv) {
			const hsv = regionHexToHsv(normalized);
			state.regionHue = hsv.h;
			state.regionSaturation = hsv.s;
			state.regionBrightness = hsv.v;
		}
		byId('regionColor').value = normalized;
		byId('regionColorHex').value = normalized.toUpperCase();
		byId('regionColorValue').textContent = normalized.toUpperCase();
		byId('regionColorSwatch').style.setProperty('--picker-color', normalized);
		document
			.querySelectorAll('[data-region-color]')
			.forEach((button) =>
				button.classList.toggle('active', button.dataset.regionColor === normalized)
			);
		renderRegionColorControls();
	}

	function setRegionColorFromHsv({
		h = state.regionHue,
		s = state.regionSaturation,
		v = state.regionBrightness
	}) {
		state.regionHue = clampRegionColorValue(h, 0, 360);
		state.regionSaturation = clampRegionColorValue(s, 0, 100);
		state.regionBrightness = clampRegionColorValue(v, 0, 100);
		setRegionColor(
			regionHsvToHex(state.regionHue, state.regionSaturation, state.regionBrightness),
			{ preserveHsv: true }
		);
	}

	function updateRegionColorSurfaceFromPointer(event) {
		const surface = byId('regionColorSurface');
		if (!surface) return;
		const bounds = surface.getBoundingClientRect();
		setRegionColorFromHsv({
			s: ((event.clientX - bounds.left) / bounds.width) * 100,
			v: 100 - ((event.clientY - bounds.top) / bounds.height) * 100
		});
	}

	function updateRegionColorHueFromPointer(event) {
		const hueControl = byId('regionColorHue');
		if (!hueControl) return;
		const bounds = hueControl.getBoundingClientRect();
		setRegionColorFromHsv({ h: ((event.clientX - bounds.left) / bounds.width) * 360 });
	}

	function renderRegionPalette() {
		const palette = byId('regionPalette');
		palette.replaceChildren();
		REGION_COLORS.forEach((color) => {
			const button = document.createElement('button');
			button.type = 'button';
			button.className = 'region-color-swatch';
			button.dataset.regionColor = color;
			button.style.setProperty('--swatch-color', color);
			button.setAttribute('aria-label', label('regionColorPreset', { color }));
			button.classList.toggle('active', state.regionColor.toLowerCase() === color);
			button.onclick = () => setRegionColor(color);
			palette.append(button);
		});
	}

	function normalizeLocale(value) {
		const locale = String(value || FALLBACK_LOCALE)
			.trim()
			.toLowerCase();
		return /^[a-z]{2}(?:-[a-z0-9]{2,8})*$/.test(locale) ? locale : FALLBACK_LOCALE;
	}

	async function loadDictionary(locale) {
		if (dictionaryCache.has(locale)) return dictionaryCache.get(locale);
		const request = fetch(`/editor/i18n/${encodeURIComponent(locale)}.json`, {
			cache: 'no-store'
		}).then((response) => {
			if (!response.ok) throw new Error('dictionaryUnavailable');
			return response.json();
		});
		dictionaryCache.set(locale, request);
		try {
			return await request;
		} catch (error) {
			dictionaryCache.delete(locale);
			throw error;
		}
	}

	async function applyLocale(requestedLocale) {
		const requestId = ++localeRequestId;
		let resolvedLocale = normalizeLocale(requestedLocale);
		let dictionary;
		try {
			dictionary = await loadDictionary(resolvedLocale);
		} catch {
			resolvedLocale = FALLBACK_LOCALE;
			dictionary = await loadDictionary(FALLBACK_LOCALE);
		}
		if (requestId !== localeRequestId) return;
		state.locale = resolvedLocale;
		document.documentElement.lang = resolvedLocale;
		setLabels(dictionary);
		document.documentElement.dataset.i18nReady = 'true';
	}

	function textStyleFor(type) {
		return {
			...(FALLBACK_TEXT_STYLES[type] || FALLBACK_TEXT_STYLES.Other_mountains),
			...(state.metadata?.textStyles?.[type] || {})
		};
	}

	function cssFontFamily(name) {
		const family =
			String(name || 'Georgia')
				.replace(/["\\]/g, '')
				.trim() || 'Georgia';
		return `"${family}", "Palatino Linotype", "Book Antiqua", Georgia, serif`;
	}

	function previewFontSize(type) {
		const entries = Object.keys(state.labels.textTypes || {});
		const sizes = entries.map((entry) => Number(textStyleFor(entry).size)).filter(Number.isFinite);
		const size = Number(textStyleFor(type).size);
		if (!Number.isFinite(size) || !sizes.length) return 17;
		const minimum = Math.min(...sizes);
		const maximum = Math.max(...sizes);
		if (maximum <= minimum) return 17;
		return Math.round(14 + ((size - minimum) / (maximum - minimum)) * 10);
	}

	function rgbaWithAlpha(color, alpha = 0.9) {
		const value = String(color || '').trim();
		const rgb = value.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
		if (rgb) return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${alpha})`;
		const hex = value.match(/^#([0-9a-f]{6})$/i);
		if (hex) {
			const number = Number.parseInt(hex[1], 16);
			return `rgba(${(number >> 16) & 255}, ${(number >> 8) & 255}, ${number & 255}, ${alpha})`;
		}
		return `rgba(4, 1, 1, ${alpha})`;
	}

	function applyTextStylePreview(element, type) {
		if (!element) return;
		const style = textStyleFor(type);
		const outline = rgbaWithAlpha(style.boldBackgroundColor, 0.92);
		element.style.setProperty(
			'--text-style-family',
			cssFontFamily(style.fontName || style.fontFamily)
		);
		element.style.setProperty('--text-style-size', `${previewFontSize(type)}px`);
		element.style.setProperty(
			'--text-style-weight',
			String(Number(style.weight) >= 600 ? 700 : 400)
		);
		element.style.setProperty('--text-style-font-style', style.italic ? 'italic' : 'normal');
		element.style.setProperty('--text-style-color', style.color || 'var(--text)');
		element.style.setProperty(
			'--text-style-spacing',
			type === 'Title' ? '0.035em' : type === 'Region' ? '0.02em' : 'normal'
		);
		element.style.setProperty(
			'--text-style-shadow',
			style.boldBackground
				? `-1px -1px 0 ${outline}, 1px -1px 0 ${outline}, -1px 1px 0 ${outline}, 1px 1px 0 ${outline}, 0 2px 5px rgba(0, 0, 0, 0.38)`
				: '0 1px 3px rgba(0, 0, 0, 0.5)'
		);
	}

	function textStyleMeta(type) {
		const style = textStyleFor(type);
		const family = String(style.fontName || style.fontFamily || 'Serif');
		const size = Number(style.size);
		return Number.isFinite(size) ? `${family} · ${Math.round(size)}` : family;
	}

	function textTypeDropdownIsOpen() {
		return byId('textTypeDropdown')?.dataset.open === 'true';
	}

	function positionTextTypeMenu() {
		const dropdown = byId('textTypeDropdown');
		const menu = byId('textTypeMenu');
		const trigger = byId('textTypeTrigger');
		const panel = document.querySelector('.tool-panel');
		if (!dropdown || !menu || !trigger || !panel || menu.hidden) return;

		if (menu.parentElement !== panel) panel.append(menu);

		const panelBounds = panel.getBoundingClientRect();
		const triggerBounds = trigger.getBoundingClientRect();
		const edge = 12;
		const gap = 7;
		const availableBelow = Math.max(0, panelBounds.bottom - triggerBounds.bottom - edge - gap);
		const availableAbove = Math.max(0, triggerBounds.top - panelBounds.top - edge - gap);
		const desiredHeight = Math.min(430, menu.scrollHeight || 430);
		const placeTop =
			availableBelow < Math.min(300, desiredHeight) && availableAbove > availableBelow;
		const availableHeight = placeTop ? availableAbove : availableBelow;
		const left = Math.max(edge, triggerBounds.left - panelBounds.left);
		const width = Math.max(0, Math.min(triggerBounds.width, panelBounds.width - left - edge));

		dropdown.dataset.placement = placeTop ? 'top' : 'bottom';
		menu.style.left = `${left}px`;
		menu.style.right = 'auto';
		menu.style.width = `${width}px`;
		menu.style.maxHeight = `${Math.max(96, Math.min(desiredHeight, availableHeight))}px`;
		menu.style.top = placeTop ? 'auto' : `${triggerBounds.bottom - panelBounds.top + gap}px`;
		menu.style.bottom = placeTop ? `${panelBounds.bottom - triggerBounds.top + gap}px` : 'auto';
	}

	function closeTextTypeDropdown({ restoreFocus = false } = {}) {
		const dropdown = byId('textTypeDropdown');
		const menu = byId('textTypeMenu');
		const trigger = byId('textTypeTrigger');
		if (!dropdown || !menu || !trigger) return;
		dropdown.dataset.open = 'false';
		menu.hidden = true;
		menu.style.removeProperty('left');
		menu.style.removeProperty('right');
		menu.style.removeProperty('top');
		menu.style.removeProperty('bottom');
		menu.style.removeProperty('width');
		menu.style.removeProperty('max-height');
		trigger.setAttribute('aria-expanded', 'false');
		if (restoreFocus) trigger.focus();
	}

	function openTextTypeDropdown({ focusSelected = false } = {}) {
		const dropdown = byId('textTypeDropdown');
		const menu = byId('textTypeMenu');
		const trigger = byId('textTypeTrigger');
		const panel = document.querySelector('.tool-panel');
		if (!dropdown || !menu || !trigger || !panel || !menu.children.length) return;
		if (menu.parentElement !== panel) panel.append(menu);
		dropdown.dataset.open = 'true';
		menu.hidden = false;
		trigger.setAttribute('aria-expanded', 'true');
		positionTextTypeMenu();
		if (focusSelected) {
			(
				menu.querySelector('[aria-selected="true"]') || menu.querySelector('.text-style-option')
			)?.focus();
		}
	}

	function setTextTypeValue(value, { notify = false } = {}) {
		const select = byId('textType');
		const trigger = byId('textTypeTrigger');
		const menu = byId('textTypeMenu');
		if (!select || !trigger || !menu) return;
		const next = state.labels.textTypes?.[value] ? value : 'Other_mountains';
		select.value = next;
		const text = state.labels.textTypes?.[next] || next;
		const sample = trigger.querySelector('.text-style-sample');
		const meta = trigger.querySelector('.text-style-meta');
		if (sample) {
			sample.textContent = text;
			applyTextStylePreview(sample, next);
		}
		if (meta) meta.textContent = textStyleMeta(next);
		menu.querySelectorAll('.text-style-option').forEach((option) => {
			option.setAttribute('aria-selected', String(option.dataset.value === next));
		});
		if (notify) select.dispatchEvent(new Event('change', { bubbles: true }));
	}

	function moveTextTypeFocus(current, direction) {
		const options = [...byId('textTypeMenu').querySelectorAll('.text-style-option')];
		if (!options.length) return;
		const index = Math.max(0, options.indexOf(current));
		options[(index + direction + options.length) % options.length].focus();
	}

	function fillTextTypes() {
		const select = byId('textType');
		const menu = byId('textTypeMenu');
		const current = select?.value || 'Other_mountains';
		if (!select || !menu) return;
		select.replaceChildren();
		menu.replaceChildren();
		Object.entries(state.labels.textTypes).forEach(([value, text]) => {
			const option = document.createElement('option');
			option.value = value;
			option.textContent = text;
			select.append(option);

			const button = document.createElement('button');
			button.type = 'button';
			button.className = 'text-style-option';
			button.dataset.value = value;
			button.setAttribute('role', 'option');
			button.setAttribute('aria-selected', 'false');

			const copy = document.createElement('span');
			copy.className = 'text-style-option-copy';
			const sample = document.createElement('span');
			sample.className = 'text-style-sample';
			sample.textContent = text;
			applyTextStylePreview(sample, value);
			const meta = document.createElement('small');
			meta.className = 'text-style-meta';
			meta.textContent = textStyleMeta(value);
			copy.append(sample, meta);

			const check = document.createElement('span');
			check.className = 'text-style-option-check';
			check.setAttribute('aria-hidden', 'true');
			check.textContent = '✓';
			button.append(copy, check);
			button.onclick = () => {
				setTextTypeValue(value, { notify: true });
				closeTextTypeDropdown({ restoreFocus: true });
			};
			button.onkeydown = (event) => {
				if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
					event.preventDefault();
					moveTextTypeFocus(button, event.key === 'ArrowDown' ? 1 : -1);
				}
				if (event.key === 'Home' || event.key === 'End') {
					event.preventDefault();
					const options = menu.querySelectorAll('.text-style-option');
					options[event.key === 'Home' ? 0 : options.length - 1]?.focus();
				}
				if (event.key === 'Escape' || event.key === 'Tab') {
					if (event.key === 'Escape') event.preventDefault();
					closeTextTypeDropdown({ restoreFocus: event.key === 'Escape' });
				}
			};
			menu.append(button);
		});
		setTextTypeValue(state.labels.textTypes[current] ? current : 'Other_mountains');
	}

	function setSessionMetadata(metadata) {
		state.metadata = metadata ? { ...metadata, logging: { ...(metadata.logging || {}), ...(state.runtimeLogging || {}) } } : null;
		metadata = state.metadata;
		state.canUndo = Boolean(metadata?.canUndo);
		state.canRedo = Boolean(metadata?.canRedo);
		if (Number.isFinite(Number(metadata?.revision))) state.serverRevision = Number(metadata.revision);
		if (Number.isFinite(Number(metadata?.renderedRevision)))
			state.renderedRevision = Number(metadata.renderedRevision);
		closeTextTypeDropdown();
		fillTextTypes();
		renderHistoryControls();
		renderViewControls();
		syncClientRendererMetadata();
	}

	function setStatus(text) {
		byId('statusText').textContent = text || '';
	}

	function showToast(text) {
		if (!text) return;
		const toast = byId('appToast');
		toast.querySelector('span').textContent = text;
		toast.hidden = false;
		clearTimeout(toastTimer);
		toastTimer = window.setTimeout(() => {
			toast.hidden = true;
		}, 3200);
	}

	function showLoading(title, text, progress = 0) {
		window.clearTimeout(state.loadingHideTimer);
		state.loadingCycle += 1;
		state.loadingStartedAt = performance.now();
		byId('loadingTitle').textContent = title;
		byId('loadingText').textContent = text || '';
		state.loadingProgress = 0;
		setLoadingProgress(progress);
		loading.hidden = false;
	}

	function hideLoading() {
		const cycle = state.loadingCycle;
		setLoadingProgress(100);
		const minimumVisible = Math.max(0, 420 - (performance.now() - state.loadingStartedAt));
		window.clearTimeout(state.loadingHideTimer);
		state.loadingHideTimer = window.setTimeout(
			() => {
				if (cycle === state.loadingCycle) loading.hidden = true;
			},
			Math.max(180, minimumVisible)
		);
	}

	function setLoadingProgress(percent) {
		const value = Math.max(state.loadingProgress, Math.max(0, Math.min(100, Math.round(percent))));
		state.loadingProgress = value;
		const progress = byId('loadingProgress');
		progress.value = value;
		byId('loadingProgressValue').textContent = `${value}%`;
	}

	function formatBytes(bytes) {
		const value = Number(bytes) || 0;
		const formatter = new Intl.NumberFormat(state.locale || FALLBACK_LOCALE, {
			maximumFractionDigits: 2
		});
		if (value >= 1024 ** 3) return `${formatter.format(value / 1024 ** 3)} ${label('gigabytes')}`;
		return `${formatter.format(value / 1024 ** 2)} ${label('megabytes')}`;
	}

	function renderHostState() {
		const host = state.host;
		byId('projectTitle').textContent = state.projectName || label('editorTitle');
		const hostError = host.errorCode
			? state.labels.errors[host.errorCode] || label('genericError')
			: '';
		const hostStatus = host.statusCode ? state.labels.statuses[host.statusCode] || '' : '';
		if (!host.statusCode) state.lastHostStatus = '';
		else if (hostStatus && host.statusCode !== state.lastHostStatus) {
			state.lastHostStatus = host.statusCode;
			if (host.statusCode === 'saved' || host.statusCode === 'exported') showToast(hostStatus);
		}
		setStatus(
			hostError ||
				hostStatus ||
				(host.saving
					? label('save')
					: host.exporting
						? label('export')
						: state.dirty
							? label('unsaved')
							: state.sessionId
								? label('ready')
								: '')
		);
		renderHistoryControls();
		renderViewControls();
		const hasActiveProject = Boolean(state.sessionId);
		byId('saveProject').disabled = !hasActiveProject || host.saving;
		document.querySelectorAll('[data-tool-button]').forEach((button) => {
			button.disabled = !hasActiveProject && !ALWAYS_AVAILABLE_TOOLS.has(button.dataset.toolButton);
		});
		if (!hasActiveProject && !ALWAYS_AVAILABLE_TOOLS.has(state.activeTool)) setTool('projects');
		const exportButton = byId('exportProject');
		const exportBusy = state.exportPreparing || host.exporting;
		exportButton.disabled = !state.sessionId || exportBusy;
		exportButton.classList.toggle('loading', exportBusy);
		exportButton.setAttribute('aria-busy', String(exportBusy));
		const storage = host.storage;
		const meter = byId('storageMeter');
		meter.hidden = !storage;
		if (storage) {
			byId('storageUsed').textContent =
				`${formatBytes(storage.usedBytes)} / ${formatBytes(storage.limitBytes)}`;
			byId('storageAvailable').textContent =
				`${label('storageAvailable')}: ${formatBytes(storage.availableBytes)}`;
			const percent =
				storage.limitBytes > 0 ? Math.min(100, (storage.usedBytes / storage.limitBytes) * 100) : 0;
			const progress = meter.querySelector('.storage-progress');
			progress.setAttribute('aria-valuemin', '0');
			progress.setAttribute('aria-valuemax', String(storage.limitBytes));
			progress.setAttribute(
				'aria-valuenow',
				String(Math.min(storage.usedBytes, storage.limitBytes))
			);
			progress.querySelector('span').style.width = `${percent}%`;
		}
		renderProjects();
		if (host.sourceCodeURL) byId('forkLink').href = host.sourceCodeURL;
		const supportEmail = typeof host.supportEmail === 'string' ? host.supportEmail.trim() : '';
		const supportLink = byId('supportEmailLink');
		const supportEmailText = byId('supportEmailText');
		if (supportLink && supportEmailText) {
			supportLink.hidden = !supportEmail;
			supportLink.href = supportEmail ? `mailto:${supportEmail}` : '#';
			supportLink.setAttribute('aria-label', label('supportContactAria', { email: supportEmail }));
			supportEmailText.textContent = supportEmail;
		}
		byId('backLink').href = '#';
	}

	function renderProjects() {
		const container = byId('projectList');
		container.replaceChildren();
		if (!state.host.projects.length) {
			const empty = document.createElement('p');
			empty.className = 'project-empty';
			empty.textContent = label('noProjects');
			container.append(empty);
			return;
		}
		state.host.projects.forEach((project) => {
			const card = document.createElement('article');
			card.className = `project-card${project.id === state.sessionId ? ' active' : ''}`;
			const main = document.createElement('button');
			main.type = 'button';
			main.className = 'project-main';
			const preview = document.createElement('span');
			preview.className = 'project-preview';
			const previewSource = state.projectPreviewData[project.id] || project.previewUrl;
			if (previewSource) {
				const image = document.createElement('img');
				image.src = previewSource;
				image.alt = label('projectPreviewAlt', { name: project.name });
				image.width = 32;
				image.height = 32;
				image.loading = 'lazy';
				image.decoding = 'async';
				image.onerror = () => {
					image.remove();
					preview.classList.add('empty');
					preview.innerHTML = iconUse('folder-open');
				};
				preview.append(image);
			} else {
				preview.classList.add('empty');
				preview.innerHTML = iconUse('folder-open');
			}
			const details = document.createElement('span');
			details.className = 'project-details';
			const name = document.createElement('strong');
			name.textContent = project.name;
			const size = document.createElement('span');
			size.textContent = formatBytes(project.size);
			details.append(name, size);
			main.append(preview, details);
			main.onclick = () => {
				state.allowNextProjectOpen = true;
				postParent('nortantis:project-open', { projectId: project.id });
			};
			const print = document.createElement('button');
			print.type = 'button';
			print.className = 'ui-button icon-only project-print';
			print.innerHTML = iconUse('printer');
			print.dataset.tooltip = label('printProject');
			print.setAttribute('aria-label', `${label('printProject')}: ${project.name}`);
			print.onclick = () => void requestProjectPrint(project);
			const rename = document.createElement('button');
			rename.type = 'button';
			rename.className = 'ui-button icon-only project-rename';
			rename.innerHTML = iconUse('pencil');
			rename.setAttribute('aria-label', `${label('renameProject')}: ${project.name}`);
			rename.onclick = () => openRenameProjectDialog(project);
			const remove = document.createElement('button');
			remove.type = 'button';
			remove.className = 'ui-button danger icon-only project-delete';
			remove.innerHTML = iconUse('trash');
			remove.setAttribute('aria-label', `${label('deleteProject')}: ${project.name}`);
			remove.onclick = () => openDeleteProjectDialog(project);
			card.append(main, print, rename, remove);
			container.append(card);
		});
	}

	function openDeleteProjectDialog(project) {
		state.deleteProjectCandidate = project;
		byId('deleteProjectMessage').textContent = label('deleteProjectConfirmation', {
			name: project.name
		});
		byId('deleteProjectDialog').showModal();
	}

	function closeDeleteProjectDialog() {
		state.deleteProjectCandidate = null;
		byId('deleteProjectDialog').close();
	}

	function openRenameProjectDialog(project) {
		state.renameProjectCandidate = project;
		byId('renameProjectName').value = project.name;
		byId('renameProjectDialog').showModal();
		byId('renameProjectName').focus();
		byId('renameProjectName').select();
	}

	function closeRenameProjectDialog() {
		state.renameProjectCandidate = null;
		byId('renameProjectDialog').close();
	}

	function postParent(type, payload = {}) {
		parent.postMessage({ type, ...payload }, '*');
	}

	function operationId(prefix) {
		const unique =
			globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
		return `${prefix}-${unique}`;
	}

	async function postJson(url, body) {
		const response = await fetch(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body)
		});
		const json = await response.json().catch(() => null);
		if (!response.ok || !json?.ok) throw new Error(json?.error || `HTTP ${response.status}`);
		return json;
	}

	function renderViewControls() {
		const hasMap = Boolean(state.sessionId && map.width && map.height);
		const zoomValue = byId('zoomValue');
		if (zoomValue) zoomValue.textContent = `${Math.round(state.scale * 100)}%`;
		['zoomOut', 'fitMap', 'zoomIn'].forEach((id) => {
			const control = byId(id);
			if (control) control.disabled = !hasMap;
		});
	}

	function fit() {
		if (!map.width || !map.height) return;
		const bounds = canvas.getBoundingClientRect();
		state.scale = Math.min(bounds.width / map.width, bounds.height / map.height) * 0.92;
		state.panX = (-map.width * state.scale) / 2;
		state.panY = (-map.height * state.scale) / 2;
		state.hasFit = true;
		applyTransform();
	}

	function zoomAt(factor, clientX, clientY) {
		if (!map.width || !map.height) return;
		const bounds = canvas.getBoundingClientRect();
		const anchorX = (clientX ?? bounds.left + bounds.width / 2) - bounds.left - bounds.width / 2;
		const anchorY = (clientY ?? bounds.top + bounds.height / 2) - bounds.top - bounds.height / 2;
		const previousScale = state.scale;
		state.scale = Math.max(0.08, Math.min(8, state.scale * factor));
		const ratio = state.scale / previousScale;
		state.panX = anchorX - (anchorX - state.panX) * ratio;
		state.panY = anchorY - (anchorY - state.panY) * ratio;
		state.hasFit = true;
		applyTransform();
	}

	function applyTransform() {
		mapSurface.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.scale})`;
		renderViewControls();
	}

	function decodeBase64Image(base64) {
		if (typeof createImageBitmap === 'function') {
			const binary = atob(base64);
			const bytes = new Uint8Array(binary.length);
			for (let index = 0; index < binary.length; index += 1)
				bytes[index] = binary.charCodeAt(index);
			return createImageBitmap(new Blob([bytes], { type: 'image/png' }));
		}
		return new Promise((resolve, reject) => {
			const image = new Image();
			image.onload = () => resolve(image);
			image.onerror = reject;
			image.src = `data:image/png;base64,${base64}`;
		});
	}

	function resizeOptimisticMap() {
		if (!optimisticMap) return;
		if (optimisticMap.width === map.width && optimisticMap.height === map.height) return;
		optimisticMap.width = map.width;
		optimisticMap.height = map.height;
		redrawOptimisticMap();
	}

	function setPreview(base64, resetView, onReady) {
		const version = ++state.previewVersion;
		const startedAt = performance.now();
		previewPatchQueue = decodeBase64Image(base64)
			.then((image) => {
				if (version !== state.previewVersion) {
					image.close?.();
					return;
				}
				map.width = image.naturalWidth || image.width;
				map.height = image.naturalHeight || image.height;
				const context = map.getContext('2d');
				if (context) {
					context.clearRect(0, 0, map.width, map.height);
					context.drawImage(image, 0, 0);
					mapSurface.style.width = `${map.width}px`;
					mapSurface.style.height = `${map.height}px`;
					resizeOptimisticMap();
					overlay.setAttribute('width', String(map.width));
					overlay.setAttribute('height', String(map.height));
					overlay.setAttribute('viewBox', `0 0 ${map.width} ${map.height}`);
					if (resetView || !state.hasFit) fit();
					else applyTransform();
					renderOverlay();
					redrawOptimisticMap();
					syncClientRendererBaseMap();
					onReady?.();
				}
				image.close?.();
				clientLog('PATCH_PIPELINE_LOGGING', 'full-preview:applied', {
					durationMs: Math.round(performance.now() - startedAt),
					width: map.width,
					height: map.height,
					base64Length: base64.length
				});
			})
			.catch((error) => {
				clientLog('PATCH_PIPELINE_LOGGING', 'full-preview:error', { error: String(error) });
			});
		return previewPatchQueue;
	}

	function applyPreviewPatch(base64, bounds) {
		if (!base64 || !bounds || !map.width || !map.height) return Promise.resolve();
		const version = state.previewVersion;
		const queuedAt = performance.now();
		previewPatchQueue = previewPatchQueue
			.catch((error) => {
				clientLog('PATCH_PIPELINE_LOGGING', 'patch:queue-recovered', { error: String(error) });
			})
			.then(async () => {
				const decodeStartedAt = performance.now();
				const image = await decodeBase64Image(base64);
				const decodedAt = performance.now();
				if (version === state.previewVersion) {
					map.getContext('2d')?.drawImage(image, Number(bounds.x), Number(bounds.y));
					syncClientRendererBaseMap();
				}
				image.close?.();
				clientLog('PATCH_PIPELINE_LOGGING', 'patch:applied', {
					queueMs: Math.round(decodeStartedAt - queuedAt),
					decodeMs: Math.round(decodedAt - decodeStartedAt),
					applyMs: Math.round(performance.now() - decodedAt),
					base64Length: base64.length,
					bounds
				});
			})
			.catch((error) => {
				clientLog('PATCH_PIPELINE_LOGGING', 'patch:error', { error: String(error), bounds });
			});
		return previewPatchQueue;
	}

	function createProjectThumbnailBase64() {
		if (!map.width || !map.height) return '';
		const thumbnail = document.createElement('canvas');
		thumbnail.width = 32;
		thumbnail.height = 32;
		const context = thumbnail.getContext('2d');
		if (!context) return '';
		context.fillStyle = '#120706';
		context.fillRect(0, 0, 32, 32);
		context.imageSmoothingEnabled = true;
		context.imageSmoothingQuality = 'high';
		const scale = Math.min(32 / map.width, 32 / map.height);
		const width = map.width * scale;
		const height = map.height * scale;
		const x = (32 - width) / 2;
		const y = (32 - height) / 2;
		context.drawImage(map, x, y, width, height);
		if (optimisticMap?.width && optimisticMap?.height)
			context.drawImage(optimisticMap, x, y, width, height);
		return thumbnail.toDataURL('image/jpeg', 0.82).slice('data:image/jpeg;base64,'.length);
	}

	function publishProjectThumbnail(force = false) {
		if (!state.sessionId) return '';
		const project = state.host.projects.find((item) => item.id === state.sessionId);
		if (!force && project?.previewUrl) return '';
		const previewBase64 = createProjectThumbnailBase64();
		if (!previewBase64) return '';
		state.projectPreviewData[state.sessionId] = `data:image/jpeg;base64,${previewBase64}`;
		renderProjects();
		postParent('nortantis:project-preview', {
			operationId: operationId('preview'),
			projectId: state.sessionId,
			previewBase64
		});
		return previewBase64;
	}

	function clearWorkspace() {
		state.workspaceRequestId += 1;
		state.sessionId = null;
		state.projectName = '';
		setSessionMetadata(null);
		resetTopology();
		clearOptimisticState();
		state.selectedText = null;
		state.selectedAsset = null;
		state.iconAssets = null;
		state.iconPreviewCache.clear();
		state.clientRenderReady = false;
		state.clientRenderLoading = false;
		state.serverRevision = 0;
		state.renderedRevision = 0;
		state.pathPreviewPoints = [];
		state.pathPreviewPolygons = [];
		state.pathPreviewEdges = [];
		window.clearTimeout(pathPreviewTimer);
		pathPreviewVersion += 1;
		queuedPathPreview = null;
		state.cursorPoint = null;
		state.brushPolygons = [];
		state.brushEdges = [];
		state.historyGroup = null;
		clearOperationQueue();
		state.canUndo = false;
		state.canRedo = false;
		state.dirty = false;
		state.hasFit = false;
		state.previewVersion += 1;
		map.width = 0;
		map.height = 0;
		optimisticMap.width = 0;
		optimisticMap.height = 0;
		mapSurface.removeAttribute('style');
		overlay.replaceChildren();
		emptyWorkspace.hidden = false;
		renderHostState();
	}

	function mapPoint(event) {
		if (!state.metadata || !map.width) return null;
		const bounds = map.getBoundingClientRect();
		return {
			x: ((event.clientX - bounds.left) / bounds.width) * state.metadata.width,
			y: ((event.clientY - bounds.top) / bounds.height) * state.metadata.height
		};
	}

	function projectToPreview(point) {
		if (!state.metadata) return { x: 0, y: 0 };
		return {
			x: (point.x / state.metadata.width) * map.width,
			y: (point.y / state.metadata.height) * map.height
		};
	}

	function projectToClient(point) {
		const bounds = map.getBoundingClientRect();
		return {
			x: bounds.left + (point.x / state.metadata.width) * bounds.width,
			y: bounds.top + (point.y / state.metadata.height) * bounds.height
		};
	}

	function resetTopology() {
		topologyRequestVersion += 1;
		state.topology = null;
		state.topologySessionId = null;
		syncClientRendererTopology();
		state.topologyLoading = false;
	}

	function polygonCentroid(points) {
		if (!points.length) return [0, 0];
		let x = 0;
		let y = 0;
		points.forEach((point) => {
			x += point[0];
			y += point[1];
		});
		return [x / points.length, y / points.length];
	}

	function buildTopology(polygons) {
		const startedAt = performance.now();
		const normalized = [];
		const byId = new Map();
		for (const raw of polygons) {
			if (
				!Number.isInteger(Number(raw?.index)) ||
				!Array.isArray(raw?.points) ||
				raw.points.length < 3
			)
				continue;
			const points = raw.points
				.map((point) => [Number(point?.[0]), Number(point?.[1])])
				.filter((point) => Number.isFinite(point[0]) && Number.isFinite(point[1]));
			if (points.length < 3) continue;
			const center =
				Array.isArray(raw.center) &&
				Number.isFinite(Number(raw.center[0])) &&
				Number.isFinite(Number(raw.center[1]))
					? [Number(raw.center[0]), Number(raw.center[1])]
					: polygonCentroid(points);
			let minX = center[0];
			let minY = center[1];
			let maxX = center[0];
			let maxY = center[1];
			for (const point of points) {
				minX = Math.min(minX, point[0]);
				minY = Math.min(minY, point[1]);
				maxX = Math.max(maxX, point[0]);
				maxY = Math.max(maxY, point[1]);
			}
			const polygon = {
				index: Number(raw.index),
				points,
				center,
				minX,
				minY,
				maxX,
				maxY,
				isWater: Boolean(raw.isWater),
				isLake: Boolean(raw.isLake),
				regionId: raw.regionId == null ? null : Number(raw.regionId)
			};
			normalized.push(polygon);
			byId.set(polygon.index, polygon);
		}
		const longestSide = Math.max(
			Number(state.metadata?.width) || 1,
			Number(state.metadata?.height) || 1
		);
		const cellSize = Math.max(24, Math.min(160, longestSide / 64));
		const grid = new Map();
		const keyFor = (x, y) => `${x}:${y}`;
		for (const polygon of normalized) {
			const minGridX = Math.floor(polygon.minX / cellSize);
			const maxGridX = Math.floor(polygon.maxX / cellSize);
			const minGridY = Math.floor(polygon.minY / cellSize);
			const maxGridY = Math.floor(polygon.maxY / cellSize);
			for (let gridX = minGridX; gridX <= maxGridX; gridX += 1) {
				for (let gridY = minGridY; gridY <= maxGridY; gridY += 1) {
					const key = keyFor(gridX, gridY);
					const bucket = grid.get(key);
					if (bucket) bucket.push(polygon);
					else grid.set(key, [polygon]);
				}
			}
		}
		clientLog('TOPOLOGY_LOGGING', 'index:built', {
			durationMs: Math.round(performance.now() - startedAt),
			polygonCount: normalized.length,
			gridBuckets: grid.size,
			cellSize
		});
		return { polygons: normalized, byId, grid, cellSize, keyFor };
	}

	async function loadTopology(sessionId = state.sessionId) {
		if (!sessionId || sessionId !== state.sessionId) return;
		const startedAt = performance.now();
		state.topologyLoading = true;
		try {
			if (!syncTopologyFromClientRenderer()) throw new Error('Client topology is unavailable');
			clientLog('TOPOLOGY_LOGGING', 'local:ready', { durationMs: Math.round(performance.now() - startedAt), polygonCount: state.topology?.polygons?.length || 0 });
			if (state.cursorPoint) updateBrushFeedback(state.cursorPoint);
		} finally {
			state.topologyLoading = false;
		}
	}

	function topologyReady() {
		return Boolean(state.topology && state.topologySessionId === state.sessionId);
	}

	function topologyCandidates(point, radius) {
		if (!topologyReady()) return [];
		const { grid, cellSize, keyFor } = state.topology;
		const minGridX = Math.floor((point.x - radius) / cellSize);
		const maxGridX = Math.floor((point.x + radius) / cellSize);
		const minGridY = Math.floor((point.y - radius) / cellSize);
		const maxGridY = Math.floor((point.y + radius) / cellSize);
		const candidates = new Map();
		for (let gridX = minGridX; gridX <= maxGridX; gridX += 1) {
			for (let gridY = minGridY; gridY <= maxGridY; gridY += 1) {
				for (const polygon of grid.get(keyFor(gridX, gridY)) || [])
					candidates.set(polygon.index, polygon);
			}
		}
		return [...candidates.values()];
	}

	function selectTopologyPolygons(point, radius) {
		const startedAt = performance.now();
		const radiusSquared = radius * radius;
		const candidates = topologyCandidates(point, radius);
		const selected = candidates.filter((polygon) => {
			const centerDx = polygon.center[0] - point.x;
			const centerDy = polygon.center[1] - point.y;
			if (centerDx * centerDx + centerDy * centerDy <= radiusSquared) return true;
			return polygon.points.some(([x, y]) => {
				const dx = x - point.x;
				const dy = y - point.y;
				return dx * dx + dy * dy <= radiusSquared;
			});
		});
		if (!selected.length && state.topology?.polygons.length) {
			let closest = null;
			let closestDistance = Number.POSITIVE_INFINITY;
			for (const polygon of candidates.length ? candidates : state.topology.polygons) {
				const dx = polygon.center[0] - point.x;
				const dy = polygon.center[1] - point.y;
				const distance = dx * dx + dy * dy;
				if (distance < closestDistance) {
					closest = polygon;
					closestDistance = distance;
				}
			}
			if (closest) selected.push(closest);
		}
		clientLog('TOPOLOGY_LOGGING', 'selection:local', {
			durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
			candidateCount: candidates.length,
			selectedCount: selected.length,
			radius
		});
		return selected;
	}

	function optimisticContext() {
		return optimisticMap?.getContext('2d') || null;
	}

	function optimisticFill(mode) {
		if (mode === 'water') return state.metadata?.oceanColor || 'rgba(42, 104, 148, 0.92)';
		if (mode === 'trees') return 'rgba(55, 126, 69, 0.58)';
		if (mode === 'erase') return 'rgba(166, 73, 60, 0.46)';
		return state.metadata?.landColor || 'rgba(181, 132, 70, 0.92)';
	}

	function drawOptimisticPolygon(polygon, mode, context = optimisticContext()) {
		if (!context || !polygon?.points?.length || !state.metadata || !map.width || !map.height)
			return;
		context.beginPath();
		polygon.points.forEach(([x, y], index) => {
			const preview = projectToPreview({ x, y });
			if (index === 0) context.moveTo(preview.x, preview.y);
			else context.lineTo(preview.x, preview.y);
		});
		context.closePath();
		const fill = optimisticFill(mode);
		context.fillStyle = fill;
		context.fill();
		context.strokeStyle = fill;
		context.lineWidth = 1.25;
		context.stroke();
	}

	function pointInsidePolygon(point, polygon) {
		let inside = false;
		const points = polygon?.points || [];
		for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
			const [xi, yi] = points[i];
			const [xj, yj] = points[j];
			const intersects =
				yi > point.y !== yj > point.y &&
				point.x < ((xj - xi) * (point.y - yi)) / ((yj - yi) || Number.EPSILON) + xi;
			if (intersects) inside = !inside;
		}
		return inside;
	}

	function operationStrokePoints(command) {
		const sourcePoints = Array.isArray(command?.clientBoundaryPoints) ? command.clientBoundaryPoints : command?.points;
		if (Array.isArray(sourcePoints))
			return sourcePoints
				.filter((point) => Array.isArray(point) && point.length >= 2)
				.map(([x, y]) => ({ x: Number(x), y: Number(y) }));
		if (Number.isFinite(Number(command?.x)) && Number.isFinite(Number(command?.y)))
			return [{ x: Number(command.x), y: Number(command.y) }];
		return [];
	}

	function polygonsForOperationStroke(command) {
		if (!topologyReady()) return [];
		const radius = Math.max(1, Number(command.radius) || 1);
		const selected = new Map();
		for (const point of operationStrokePoints(command))
			for (const polygon of selectTopologyPolygons(point, radius)) selected.set(polygon.index, polygon);
		return [...selected.values()];
	}

	function polygonsForClientCenterIds(command) {
		if (!topologyReady() || !Array.isArray(command?.clientCenterIds)) return [];
		return command.clientCenterIds
			.map((id) => state.topology.byId.get(Number(id)))
			.filter(Boolean);
	}

	function closestTopologyPolygon(point) {
		if (!topologyReady()) return null;
		const candidates = topologyCandidates(point, 64);
		let closest = null;
		let distance = Number.POSITIVE_INFINITY;
		for (const polygon of candidates.length ? candidates : state.topology.polygons) {
			if (pointInsidePolygon(point, polygon)) return polygon;
			const dx = polygon.center[0] - point.x;
			const dy = polygon.center[1] - point.y;
			const next = dx * dx + dy * dy;
			if (next < distance) {
				distance = next;
				closest = polygon;
			}
		}
		return closest;
	}

	function drawPreviewPath(context, command, color, width, dashed = false) {
		const points = operationStrokePoints(command);
		if (points.length < 2) return;
		context.save();
		context.beginPath();
		points.forEach((point, index) => {
			const preview = projectToPreview(point);
			if (!index) context.moveTo(preview.x, preview.y);
			else context.lineTo(preview.x, preview.y);
		});
		context.strokeStyle = color;
		context.lineWidth = Math.max(2, (Number(command.width) || width) * (map.width / state.metadata.width));
		context.lineCap = 'round';
		context.lineJoin = 'round';
		if (dashed) context.setLineDash([8, 6]);
		context.stroke();
		context.restore();
	}

	function drawTextPreview(context, command) {
		if (!Number.isFinite(Number(command.x)) || !Number.isFinite(Number(command.y))) return;
		const point = projectToPreview({ x: Number(command.x), y: Number(command.y) });
		const style = state.metadata?.textStyles?.[command.textType] || FALLBACK_TEXT_STYLES[command.textType] || FALLBACK_TEXT_STYLES.Other_mountains;
		const scale = map.width / Math.max(1, state.metadata.width);
		const size = Math.max(10, Number(style?.size || 24) * scale);
		context.save();
		context.font = `${style?.italic ? 'italic ' : ''}${style?.weight || 400} ${size}px ${style?.fontFamily || 'Georgia'}`;
		context.textAlign = 'center';
		context.textBaseline = 'middle';
		context.lineWidth = Math.max(2, size * 0.12);
		context.strokeStyle = 'rgba(25, 18, 13, .78)';
		context.fillStyle = style?.color || 'rgba(250, 249, 217, 1)';
		context.strokeText(String(command.text || ''), point.x, point.y);
		context.fillText(String(command.text || ''), point.x, point.y);
		context.restore();
	}

	function iconPreviewKey(command) {
		return `${command?.iconKind || ''}:${command?.artPack || ''}:${command?.groupId || ''}:${command?.iconName || ''}`;
	}

	function drawIconPreview(context, command) {
		const point = projectToPreview({ x: Number(command.x), y: Number(command.y) });
		const cached = state.iconPreviewCache.get(iconPreviewKey(command));
		const size = Math.max(24, 54 * (map.width / Math.max(1, state.metadata.width)));
		if (cached?.complete && cached.naturalWidth) {
			const ratio = cached.naturalHeight / cached.naturalWidth;
			context.drawImage(cached, point.x - size / 2, point.y - (size * ratio) / 2, size, size * ratio);
			return;
		}
		context.save();
		context.beginPath();
		context.arc(point.x, point.y, size * 0.35, 0, Math.PI * 2);
		context.fillStyle = 'rgba(236, 204, 128, .78)';
		context.fill();
		context.restore();
	}

	function drawTreeStrokePreview(context, command) {
		const polygons = polygonsForClientCenterIds(command);
		if (!polygons.length) {
			for (const polygon of polygonsForOperationStroke(command)) drawOptimisticPolygon(polygon, 'trees', context);
			return;
		}
		const key = `trees:${command?.artPack || ''}:${command?.treeType || ''}:${command?.previewIconName || ''}`;
		const image = state.iconPreviewCache.get(key);
		const scale = map.width / Math.max(1, state.metadata.width);
		const size = Math.max(10, 26 * scale);
		context.save();
		context.globalAlpha = Math.max(0.45, Math.min(0.95, Number(command.density) || 0.5));
		for (const polygon of polygons) {
			const point = projectToPreview({ x: polygon.center[0], y: polygon.center[1] });
			if (image?.complete && image.naturalWidth) {
				const ratio = image.naturalHeight / image.naturalWidth;
				context.drawImage(image, point.x - size / 2, point.y - size * ratio / 2, size, size * ratio);
			} else {
				context.beginPath();
				context.arc(point.x, point.y, size * 0.28, 0, Math.PI * 2);
				context.fillStyle = 'rgba(55, 126, 69, .88)';
				context.fill();
			}
		}
		context.restore();
	}

	function drawClientOperationPreview(entry, context) {
		const command = entry?.command;
		const type = command?.type;
		if (!type || !state.metadata) return;
		if (type === 'terrain.stroke' || type === 'terrain.brush') {
			const polygons = polygonsForClientCenterIds(command);
			for (const polygon of polygons.length ? polygons : polygonsForOperationStroke(command))
				drawOptimisticPolygon(polygon, command.mode === 'water' ? 'water' : 'land', context);
			return;
		}
		if (type === 'trees.center.set' || type === 'trees.stroke') {
			drawTreeStrokePreview(context, command);
			return;
		}
		if (type === 'trees.center.clear' || type === 'relief.erase' || type === 'relief.erase.stroke') {
			const polygons = polygonsForClientCenterIds(command);
			for (const polygon of polygons.length ? polygons : polygonsForOperationStroke(command)) drawOptimisticPolygon(polygon, 'erase', context);
			return;
		}
		if (type === 'region.paint') {
			const preparedPolygons = polygonsForClientCenterIds(command);
			const point = operationStrokePoints(command)[0];
			const target = point ? closestTopologyPolygon(point) : null;
			const related = preparedPolygons.length
				? preparedPolygons
				: target ? (target.regionId == null ? [target] : state.topology.polygons.filter((polygon) => polygon.regionId === target.regionId)) : [];
			if (!related.length) return;
			context.save();
			context.globalAlpha = 1;
			for (const polygon of related) {
				context.beginPath();
				polygon.points.forEach(([x, y], index) => {
					const p = projectToPreview({ x, y });
					if (!index) context.moveTo(p.x, p.y);
					else context.lineTo(p.x, p.y);
				});
				context.closePath();
				const fill = command.color || '#b9945d';
				context.fillStyle = fill;
				context.fill();
				context.strokeStyle = fill; context.lineWidth = 1.25; context.stroke();
			}
			context.restore();
			return;
		}
		if (type === 'region.islands.lasso') {
			const lasso = operationStrokePoints(command);
			if (lasso.length < 3 || !topologyReady()) return;
			context.save();
			context.globalAlpha = 1;
			for (const polygon of state.topology.polygons) {
				const center = { x: polygon.center[0], y: polygon.center[1] };
				if (!pointInsidePolygon(center, { points: lasso.map(({ x, y }) => [x, y]) })) continue;
				context.beginPath();
				polygon.points.forEach(([x, y], index) => {
					const p = projectToPreview({ x, y });
					if (!index) context.moveTo(p.x, p.y);
					else context.lineTo(p.x, p.y);
				});
				context.closePath();
				const fill = command.color || '#b9945d';
				context.fillStyle = fill;
				context.fill();
				context.strokeStyle = fill; context.lineWidth = 1.25; context.stroke();
			}
			context.restore();
			return;
		}
		if (type === 'region.boundary.draw') return drawPreviewPath(context, command, 'rgba(245, 222, 156, .95)', 3);
		if (type === 'region.boundary.erase') return drawPreviewPath(context, command, 'rgba(196, 74, 63, .9)', 6, true);
		if (type === 'road.add' || type === 'road.draw') return drawPreviewPath(context, command, 'rgba(88, 61, 41, .95)', 3);
		if (type === 'road.erase') return drawPreviewPath(context, command, 'rgba(196, 74, 63, .9)', 7, true);
		if (type === 'river.draw') return drawPreviewPath(context, command, 'rgba(73, 146, 204, .96)', 3);
		if (type === 'river.erase') return drawPreviewPath(context, command, 'rgba(196, 74, 63, .9)', 7, true);
		if (type === 'text.add' || type === 'text.update') return drawTextPreview(context, command);
		if (type === 'text.delete' && Number.isFinite(Number(command.previewX)) && Number.isFinite(Number(command.previewY))) {
			const point = projectToPreview({ x: Number(command.previewX), y: Number(command.previewY) });
			context.save();
			context.fillStyle = 'rgba(196, 74, 63, .42)';
			context.fillRect(point.x - 80, point.y - 24, 160, 48);
			context.restore();
			return;
		}
		if (type === 'icon.center.set') return drawIconPreview(context, command);
		if (type === 'icon.center.clear') {
			const point = projectToPreview({ x: Number(command.x), y: Number(command.y) });
			context.save();
			context.strokeStyle = 'rgba(196, 74, 63, .95)';
			context.lineWidth = 4;
			context.beginPath();
			context.moveTo(point.x - 12, point.y - 12);
			context.lineTo(point.x + 12, point.y + 12);
			context.moveTo(point.x + 12, point.y - 12);
			context.lineTo(point.x - 12, point.y + 12);
			context.stroke();
			context.restore();
		}
	}

	function redrawOptimisticMap() {
		const context = optimisticContext();
		if (!context) return;
		context.clearRect(0, 0, optimisticMap.width, optimisticMap.height);
		for (const operation of state.localPreviewOperations) drawClientOperationPreview(operation, context);
		for (const [centerId, optimistic] of state.optimisticCells) {
			const polygon = optimistic.polygon || state.topology?.byId.get(centerId);
			if (polygon) drawOptimisticPolygon(polygon, optimistic.mode, context);
		}
	}

	function clearOptimisticState() {
		state.optimisticCells.clear();
		state.terrainOptimisticCommits.clear();
		state.localPreviewOperations = [];
		state.terrainGesture = null;
		state.iconGesture = null;
		optimisticContext()?.clearRect(0, 0, optimisticMap.width, optimisticMap.height);
	}

	function addOptimisticPolygons(polygons, mode, token) {
		const context = optimisticContext();
		let changed = 0;
		for (const polygon of polygons) {
			const previous = state.optimisticCells.get(polygon.index);
			if (previous?.token === token && previous.mode === mode) continue;
			state.optimisticCells.set(polygon.index, { token, mode, polygon });
			drawOptimisticPolygon(polygon, mode, context);
			changed += 1;
		}
		if (changed)
			clientLog('OPTIMISTIC_RENDER_LOGGING', 'cells:painted', {
				token,
				mode,
				changed,
				pending: state.optimisticCells.size
			});
	}

	function settleOptimisticCommit(commit, succeeded) {
		if (!commit) return;
		state.terrainOptimisticCommits.delete(commit.token);
		let cleared = 0;
		for (const [centerId, optimistic] of [...state.optimisticCells]) {
			if (optimistic?.token !== commit.token) continue;
			state.optimisticCells.delete(centerId);
			cleared += 1;
		}
		redrawOptimisticMap();
		clientLog('OPTIMISTIC_RENDER_LOGGING', succeeded ? 'commit:confirmed' : 'commit:rolled-back', {
			token: commit.token,
			cleared,
			pending: state.optimisticCells.size
		});
	}

	function retireTransientOptimisticCommit(commit) {
		if (!commit) return;
		state.terrainOptimisticCommits.delete(commit.token);
		for (const [centerId, optimistic] of [...state.optimisticCells])
			if (optimistic?.token === commit.token) state.optimisticCells.delete(centerId);
		redrawOptimisticMap();
	}

	function addLocalPreviewOperation(command) {
		if (command?.type === 'region.paint' && Number.isInteger(Number(command.clientTargetRegionId))) {
			state.localPreviewOperations = state.localPreviewOperations.filter((operation) =>
				operation.command?.type !== 'region.paint'
				|| Number(operation.command?.clientTargetRegionId) !== Number(command.clientTargetRegionId));
		}
		const entry = {
			id: ++state.localOperationCounter,
			command: JSON.parse(JSON.stringify(command)),
			serverRevision: null
		};
		state.localPreviewOperations.push(entry);
		clientOperationLog(command, 'preview:local', { localOperationId: entry.id });
		redrawOptimisticMap();
		return entry;
	}

	function removeLocalPreviewOperation(localOperationId) {
		if (!localOperationId) return;
		state.localPreviewOperations = state.localPreviewOperations.filter(
			(operation) => operation.id !== localOperationId
		);
		redrawOptimisticMap();
	}

	function acknowledgeLocalPreviewOperation(localOperationId, revision) {
		const operation = state.localPreviewOperations.find((entry) => entry.id === localOperationId);
		if (!operation) return;
		operation.serverRevision = revision;
		clientOperationLog(operation.command, 'server:acknowledged', {
			localOperationId,
			revision
		});
	}

	function addServerTerrainPreviewToOptimisticFill() {}

	function renderOverlay() {
		if (overlayRenderFrame) return;
		overlayRenderFrame = requestAnimationFrame(() => {
			overlayRenderFrame = 0;
			renderOverlayNow();
		});
	}

	function renderOverlayNow() {
		overlay.replaceChildren();
		if (state.pathPreviewEdges.length) {
			state.pathPreviewEdges
				.filter((edge) => edge.internal)
				.forEach((edge) => appendOverlayPath(edge.points, 'path-edge-internal'));
			state.pathPreviewEdges
				.filter((edge) => !edge.internal)
				.forEach((edge) => appendOverlayPath(edge.points, 'path-edge-boundary'));
		} else {
			state.pathPreviewPolygons.forEach((polygon) => appendOverlayPolygon(polygon, 'path-cell'));
		}
		const brushRenderedByClient = syncClientRendererBrushGhost();
		if (!brushRenderedByClient) {
			if (state.brushEdges.length) {
				state.brushEdges
					.filter((edge) => edge.internal)
					.forEach((edge) => appendOverlayPath(edge.points, 'brush-edge-internal'));
				state.brushEdges
					.filter((edge) => !edge.internal)
					.forEach((edge) => appendOverlayPath(edge.points, 'brush-edge-boundary'));
			}
		}
		const brush = brushFeedback();
		if (!brushRenderedByClient && brush && state.cursorPoint) {
			const point = projectToPreview(state.cursorPoint);
			const radius = (brush.radius / state.metadata.width) * map.width;
			const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
			circle.setAttribute('class', 'brush-radius');
			circle.setAttribute('cx', String(point.x));
			circle.setAttribute('cy', String(point.y));
			circle.setAttribute('r', String(radius));
			overlay.append(circle);
		}
		const activeStroke =
			state.activeTool === 'provinces'
				? state.boundaryPoints
				: state.activeTool === 'lines'
					? state.linePoints
					: [];
		let previewStroke = state.pathPreviewPoints.length > 1 ? state.pathPreviewPoints : activeStroke;
		if (
			state.activeTool === 'provinces' &&
			state.provinceMode === 'lasso' &&
			previewStroke.length > 2
		) {
			const first = previewStroke[0];
			const last = previewStroke.at(-1);
			if (Math.hypot(first.x - last.x, first.y - last.y) > 0.001)
				previewStroke = [...previewStroke, first];
		}
		if (previewStroke.length > 1) {
			const path = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
			path.setAttribute('class', 'stroke-preview');
			path.setAttribute(
				'points',
				previewStroke
					.map((point) => {
						const p = projectToPreview(point);
						return `${p.x},${p.y}`;
					})
					.join(' ')
			);
			overlay.append(path);
		}
		if (state.selectedText) {
			const point = projectToPreview(state.textDragPoint || state.selectedText);
			const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
			rect.setAttribute('class', 'text-selection');
			rect.setAttribute('x', String(point.x - 70));
			rect.setAttribute('y', String(point.y - 18));
			rect.setAttribute('width', '140');
			rect.setAttribute('height', '36');
			rect.setAttribute('rx', '4');
			overlay.append(rect);
		}
	}

	function appendOverlayPolygon(polygon, className) {
		if (!Array.isArray(polygon.points) || polygon.points.length < 3) return;
		const cell = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
		cell.setAttribute('class', className);
		cell.setAttribute(
			'points',
			polygon.points
				.map(([x, y]) => {
					const p = projectToPreview({ x, y });
					return `${p.x},${p.y}`;
				})
				.join(' ')
		);
		overlay.append(cell);
	}

	function appendOverlayPath(points, className) {
		if (!Array.isArray(points) || points.length < 2) return;
		const path = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
		path.setAttribute('class', className);
		path.setAttribute(
			'points',
			points
				.map(([x, y]) => {
					const point = projectToPreview({ x, y });
					return `${point.x},${point.y}`;
				})
				.join(' ')
		);
		overlay.append(path);
	}

	function brushFeedback() {
		if (state.activeTool === 'terrain') return { radius: state.terrainRadius / 2, exact: true };
		if (
			state.activeTool === 'provinces' &&
			(state.provinceMode === 'boundaryDraw' || state.provinceMode === 'boundaryErase')
		)
			return { radius: state.boundaryRadius, exact: false };
		if (state.activeTool === 'lines') return { radius: state.lineRadius, exact: false };
		if (
			state.activeTool === 'icons' &&
			(state.iconMode === 'erase' || state.selectedAsset?.type === 'trees')
		)
			return { radius: state.treeRadius / 2, exact: true };
		return null;
	}

	function updateBrushFeedback(point) {
		state.cursorPoint = point;
		const brush = brushFeedback();
		if (!brush?.exact || !state.sessionId) {
			state.brushPolygons = [];
			state.brushEdges = [];
			renderOverlay();
			return;
		}
		if (topologyReady()) {
			if (state.drawing && state.activeTool === 'icons') {
				state.brushPolygons = [];
				state.brushEdges = [];
				renderOverlay();
				return;
			}
			state.brushPolygons = selectTopologyPolygons(point, brush.radius);
			state.brushEdges = [];
			window.clearTimeout(brushSelectionTimer);
			brushSelectionVersion += 1;
			queuedBrushSelection = null;
			renderOverlay();
			return;
		}
		state.brushPolygons = [];
		state.brushEdges = [];
		renderOverlay();
		window.clearTimeout(brushSelectionTimer);
		const version = ++brushSelectionVersion;
		const type = state.activeTool === 'icons' ? 'trees.brush' : 'terrain.brush';
		const terrainToken = type === 'terrain.brush' ? state.terrainGesture?.token || null : null;
		brushSelectionTimer = window.setTimeout(
			() => requestBrushSelection({ point, radius: brush.radius, type, version, terrainToken }),
			45
		);
	}

	async function requestBrushSelection(request) {
		if (!topologyReady()) await loadTopology(state.sessionId);
		if (request.version !== brushSelectionVersion) return;
		state.brushPolygons = topologyReady() ? selectTopologyPolygons(request.point, request.radius) : [];
		state.brushEdges = [];
		renderOverlay();
	}

	function schedulePathPreview(points, type, radius) {
		window.clearTimeout(pathPreviewTimer);
		pathPreviewVersion += 1;
		queuedPathPreview = null;
		state.pathPreviewPoints = [...points];
		state.pathPreviewEdges = [];
		state.pathPreviewPolygons = [];
		if (type === 'region.islands.lasso' && points.length >= 3 && topologyReady()) {
			const shape = { points: points.map(({ x, y }) => [x, y]) };
			state.pathPreviewPolygons = state.topology.polygons.filter((polygon) =>
				pointInsidePolygon({ x: polygon.center[0], y: polygon.center[1] }, shape)
			);
		}
		clientLog('OPTIMISTIC_RENDER_LOGGING', 'path-preview:local', {
			type,
			pointCount: points.length,
			radius,
			polygonCount: state.pathPreviewPolygons.length
		});
		renderOverlay();
	}

	async function openProject(data) {
		if (!data?.projectId || !data?.projectBase64) return;
		const runtime = clientProjectRuntime();
		if (!runtime) { setStatus(label('genericError')); return; }
		const workspaceRequestId = ++state.workspaceRequestId;
		window.clearTimeout(pathPreviewTimer);
		pathPreviewVersion += 1;
		queuedPathPreview = null;
		state.sessionId = data.projectId;
		state.projectName = data.name || label('editorTitle');
		state.projectDocument = null;
		state.clientRenderReady = false;
		state.clientRenderLoading = true;
		syncClientRendererSession();
		state.hasFit = false;
		state.dirty = false;
		state.selectedText = null;
		state.iconAssets = null;
		state.iconPreviewCache.clear();
		state.selectedAsset = null;
		state.serverRevision = 0;
		state.renderedRevision = 0;
		resetTopology();
		clearOptimisticState();
		state.historyGroup = null;
		clearOperationQueue();
		state.clientHistory = [];
		state.clientRedo = [];
		state.canUndo = false;
		state.canRedo = false;
		state.pathPreviewPoints = [];
		state.pathPreviewPolygons = [];
		state.pathPreviewEdges = [];
		emptyWorkspace.hidden = true;
		renderHostState();
		showLoading(label('loadingProject'), label('opening'), 8);
		try {
			const result = await runtime.open(data.projectBase64, state.projectName);
			if (workspaceRequestId !== state.workspaceRequestId) return;
			setLoadingProgress(65);
			await loadClientProject(result, { resetView: true });
			if (workspaceRequestId !== state.workspaceRequestId) return;
			publishProjectThumbnail(false);
			setStatus(label('ready'));
		} catch (error) {
			clientLog('CLIENT_RENDERER_LOGGING', 'project:open:error', { error: String(error) });
			if (workspaceRequestId === state.workspaceRequestId) setStatus(label('genericError'));
		} finally {
			if (workspaceRequestId === state.workspaceRequestId) { state.clientRenderLoading = false; hideLoading(); }
		}
	}

	async function currentProject(currentOperationId, sessionId = state.sessionId) {
		if (!sessionId) throw new Error('Missing editor session');
		await whenEditorIdle();
		if (state.sessionId !== sessionId) throw new Error('Editor session changed');
		const renderer = clientRenderer();
		const runtime = clientProjectRuntime();
		if (!renderer?.isRenderModelReady?.() || !runtime) throw new Error('Client project runtime is unavailable');
		await renderer.whenIdle?.();
		const model = renderer.exportRenderModel?.();
		if (!model) throw new Error('Client render model is unavailable');
		const projectBase64 = await runtime.serialize(state.projectDocument, model);
		const reopened = await runtime.open(projectBase64, state.projectName);
		state.projectDocument = reopened.raw;
		clearOperationQueue();
		return projectBase64;
	}

	async function saveProject() {
		if (!state.sessionId) return;
		const sessionId = state.sessionId;
		const currentOperationId = operationId('save');
		setStatus(label('save'));
		try {
			const projectBase64 = await currentProject(currentOperationId, sessionId);
			await previewPatchQueue;
			if (state.sessionId !== sessionId) throw new Error('Editor session changed');
			const previewBase64 = createProjectThumbnailBase64();
			if (previewBase64)
				state.projectPreviewData[sessionId] = `data:image/jpeg;base64,${previewBase64}`;
			postParent('nortantis:save', {
				operationId: currentOperationId,
				projectId: sessionId,
				projectBase64,
				previewBase64
			});
			state.dirty = false;
		} catch {
			if (state.sessionId === sessionId) setStatus(label('genericError'));
		}
	}

	async function exportProject() {
		if (!state.sessionId || state.exportPreparing || state.host.exporting) return;
		const sessionId = state.sessionId;
		const currentOperationId = operationId('export');
		state.exportPreparing = true;
		state.exportHostStarted = false;
		renderHostState();
		setStatus(label('export'));
		try {
			const projectBase64 = await currentProject(currentOperationId, sessionId);
			await previewPatchQueue;
			if (state.sessionId !== sessionId) throw new Error('Editor session changed');
			const previewBase64 = createProjectThumbnailBase64();
			if (previewBase64)
				state.projectPreviewData[sessionId] = `data:image/jpeg;base64,${previewBase64}`;
			const imageBase64 = await clientRenderer()?.exportImageBase64?.('jpg', 0.94);
			if (!imageBase64) throw new Error('Client export image is unavailable');
			postParent('nortantis:export', {
				operationId: currentOperationId,
				projectId: sessionId,
				projectBase64,
				previewBase64,
				imageBase64,
				format: 'jpg'
			});
		} catch {
			state.exportPreparing = false;
			state.exportHostStarted = false;
			renderHostState();
			if (state.sessionId === sessionId) setStatus(label('genericError'));
		}
	}

	async function requestProjectPrint(project) {
		if (project.id !== state.sessionId) {
			postParent('nortantis:print', { projectId: project.id, name: project.name });
			return;
		}
		const sessionId = state.sessionId;
		const currentOperationId = operationId('save');
		try {
			const projectBase64 = await currentProject(currentOperationId, sessionId);
			await previewPatchQueue;
			if (state.sessionId !== sessionId) throw new Error('Editor session changed');
			const previewBase64 = createProjectThumbnailBase64();
			const imageBase64 = await clientRenderer()?.exportImageBase64?.('png');
			postParent('nortantis:print', {
				operationId: currentOperationId,
				projectId: sessionId,
				name: project.name,
				projectBase64,
				previewBase64,
				imageBase64
			});
		} catch {
			if (state.sessionId === sessionId) setStatus(label('genericError'));
		}
	}

	function setTool(tool) {
		if (!state.sessionId && !ALWAYS_AVAILABLE_TOOLS.has(tool)) return;
		if (state.terrainGesture) cancelTerrainGesture();
		if (state.iconGesture) cancelIconGesture();
		state.activeTool = tool;
		state.boundaryPoints = [];
		state.linePoints = [];
		state.pathPreviewPoints = [];
		state.pathPreviewPolygons = [];
		state.pathPreviewEdges = [];
		pathPreviewVersion += 1;
		queuedPathPreview = null;
		state.drawing = false;
		state.cursorPoint = null;
		state.brushPolygons = [];
		state.brushEdges = [];
		brushSelectionVersion += 1;
		queuedBrushSelection = null;
		document
			.querySelectorAll('[data-tool-button]')
			.forEach((button) => button.classList.toggle('active', button.dataset.toolButton === tool));
		document
			.querySelectorAll('[data-tool-panel]')
			.forEach((panel) => panel.classList.toggle('active', panel.dataset.toolPanel === tool));
		if (tool === 'icons') void loadIconAssets();
		renderOverlay();
	}

	function notifyEditorIdle() {
		if (state.editPending) return;
		const resolvers = state.operationIdleResolvers.splice(0);
		resolvers.forEach((resolve) => resolve());
	}

	function whenEditorIdle() {
		if (!state.editPending) return Promise.resolve();
		return new Promise((resolve) => state.operationIdleResolvers.push(resolve));
	}

	function clearOperationQueue() {
		window.clearTimeout(operationFlushTimer);
		operationFlushTimer = 0;
		window.clearTimeout(canonicalRenderTimer);
		canonicalRenderTimer = 0;
		state.operationQueue.splice(0);
		state.clientHistory = [];
		state.clientRedo = [];
		state.canUndo = false;
		state.canRedo = false;
		notifyEditorIdle();
		renderHistoryControls();
	}

	function renderHistoryControls() {
		const undo = byId('undoEdit');
		const redo = byId('redoEdit');
		if (!undo || !redo) return;
		const hasSession = Boolean(state.sessionId);
		undo.disabled = !hasSession || !state.canUndo;
		redo.disabled = !hasSession || !state.canRedo;
		undo.setAttribute('aria-busy', String(state.editPending));
		redo.setAttribute('aria-busy', String(state.editPending));
	}

	function clientRenderedOperation(type) {
		return type === 'terrain.stroke' || type === 'terrain.brush'
			|| type === 'region.paint' || type === 'region.islands.lasso'
			|| type === 'region.boundary.draw' || type === 'region.boundary.erase'
			|| type === 'text.add' || type === 'text.update' || type === 'text.delete'
			|| type === 'road.add' || type === 'road.draw' || type === 'road.erase'
			|| type === 'river.draw' || type === 'river.erase'
			|| type === 'relief.erase' || type === 'relief.erase.stroke'
			|| type === 'icon.center.clear' || type === 'trees.center.clear';
	}

	function applyPreparedOperationToTopology(command) {
		if (!topologyReady() || !Array.isArray(command?.clientCenterIds)) return;
		const ids = command.clientCenterIds.map(Number).filter(Number.isInteger);
		if (command.type === 'terrain.stroke' || command.type === 'terrain.brush') {
			const water = command.mode === 'water';
			for (const id of ids) {
				const polygon = state.topology.byId.get(id);
				if (!polygon) continue;
				polygon.isWater = water;
				polygon.isLake = false;
				if (water) polygon.regionId = null;
				else if (polygon.regionId == null) {
					let nearest = null;
					let distance = Number.POSITIVE_INFINITY;
					for (const candidate of topologyCandidates({ x: polygon.center[0], y: polygon.center[1] }, 160)) {
						if (candidate.index === id || candidate.isWater || candidate.regionId == null) continue;
						const next = Math.hypot(candidate.center[0] - polygon.center[0], candidate.center[1] - polygon.center[1]);
						if (next < distance) { distance = next; nearest = candidate.regionId; }
					}
					polygon.regionId = nearest;
				}
			}
		}
		if (command.type === 'region.paint' || command.type === 'region.islands.lasso') {
			const targetRegionId = Number(command.clientTargetRegionId);
			if (!Number.isInteger(targetRegionId)) return;
			for (const id of ids) {
				const polygon = state.topology.byId.get(id);
				if (polygon && !polygon.isWater) polygon.regionId = targetRegionId;
			}
		}
	}

	function historyOperations() {
		return state.clientHistory.flatMap((group) => group.operations.map((operation) => JSON.parse(JSON.stringify(operation))));
	}

	function rebuildPersistenceQueueFromHistory() {
		state.operationQueue = historyOperations().map((payload) => ({ kind: 'edit', payload, sessionId: state.sessionId, localPreviewId: null }));
	}

	function recordClientHistory(command, coalesce) {
		const key = command.historyGroup || `operation:${command.clientOperationId}`;
		const last = state.clientHistory.at(-1);
		if (last?.key === key) {
			const previous = last.operations.at(-1);
			if (coalesce && previous?.type === command.type) last.operations[last.operations.length - 1] = JSON.parse(JSON.stringify(command));
			else last.operations.push(JSON.parse(JSON.stringify(command)));
		} else {
			state.clientHistory.push({ key, operations: [JSON.parse(JSON.stringify(command))] });
		}
		state.clientRedo = [];
		state.canUndo = state.clientHistory.length > 0;
		state.canRedo = false;
		renderHistoryControls();
	}

	function enqueueEditorOperation(kind, payload, { coalesce = false, localPreviewId = null } = {}) {
		if (!state.sessionId || kind !== 'edit') return Promise.resolve(null);
		const sessionId = state.sessionId;
		if (coalesce) {
			const previous = state.operationQueue.at(-1);
			if (previous?.kind === 'edit' && previous.sessionId === sessionId
				&& previous.payload.type === payload.type && previous.payload.historyGroup === payload.historyGroup) {
				state.operationQueue[state.operationQueue.length - 1] = { kind, payload, sessionId, localPreviewId };
				clientOperationLog(payload, 'queue:coalesced', { queued: state.operationQueue.length });
				return Promise.resolve({ ok: true, local: true });
			}
		}
		state.operationQueue.push({ kind, payload, sessionId, localPreviewId });
		clientOperationLog(payload, 'queue:local', { queued: state.operationQueue.length });
		return Promise.resolve({ ok: true, local: true });
	}

	async function processEditorOperations() {
		// Operations are authoritative in RendererDocument. The queue only exists so older
		// editor code can keep its batching bookkeeping without any runtime server dependency.
		state.operationQueue = [];
		state.editPending = false;
		notifyEditorIdle();
	}

	function sendEdit(command, coalesce = false, options = {}) {
		const startedAt = performance.now();
		const renderer = clientRenderer();
		let nextCommand = state.historyGroup && !command.historyGroup
			? { ...command, historyGroup: state.historyGroup }
			: { ...command };
		nextCommand.clientOperationId = ++state.localOperationCounter;
		if (state.clientRenderReady && renderer?.isRenderModelReady?.()) nextCommand = renderer.prepareOperation(nextCommand);
		if ((nextCommand.type === 'region.boundary.draw' || nextCommand.type === 'region.boundary.erase')
			&& (!Array.isArray(nextCommand.clientBoundaryEdgeIds) || !nextCommand.clientBoundaryEdgeIds.length)) {
			clientOperationLog(nextCommand, 'client:snap-failed', { pointCount: operationStrokePoints(nextCommand).length, durationMs: Math.round((performance.now() - startedAt) * 10) / 10 });
			setStatus(label('genericError'));
			return Promise.resolve(null);
		}

		const usesOptimisticCells = Boolean(options.optimisticCommit && (nextCommand.type === 'terrain.stroke' || nextCommand.type === 'terrain.brush'));
		const previewOperation = usesOptimisticCells ? null : addLocalPreviewOperation(nextCommand);
		applyPreparedOperationToTopology(nextCommand);
		recordClientHistory(nextCommand, coalesce);
		const queued = enqueueEditorOperation('edit', nextCommand, { coalesce, localPreviewId: previewOperation?.id || null });
		state.dirty = true;
		setStatus(label('unsaved'));

		if (state.clientRenderReady && renderer?.isRenderModelReady?.()) {
			if (clientRenderedOperation(nextCommand.type)) {
				const rendered = renderer.recordOperation(nextCommand);
				// applyPreparedOperationToTopology already patches terrain/region hit-testing in O(changed cells).
				// Only a boundary split/merge changes topology structure enough to require rebuilding the index.
				if (nextCommand.type === 'region.boundary.draw' || nextCommand.type === 'region.boundary.erase') syncTopologyFromClientRenderer();
				clientOperationLog(nextCommand, 'client:applied', { durationMs: Math.round((performance.now() - startedAt) * 10) / 10, changedCenterCount: Array.isArray(nextCommand.clientCenterIds) ? nextCommand.clientCenterIds.length : 0 });
				void rendered.then(() => {
					if (previewOperation) removeLocalPreviewOperation(previewOperation.id);
					if (options.optimisticCommit) settleOptimisticCommit(options.optimisticCommit, true);
					clientOperationLog(nextCommand, 'render:complete', { durationMs: Math.round((performance.now() - startedAt) * 10) / 10 });
				}).catch((error) => clientOperationLog(nextCommand, 'client:render-error', { error: String(error), durationMs: Math.round((performance.now() - startedAt) * 10) / 10 }));
			} else if (options.optimisticCommit) {
				settleOptimisticCommit(options.optimisticCommit, true);
			}
		} else {
			clientOperationLog(nextCommand, 'client:applied', { durationMs: Math.round((performance.now() - startedAt) * 10) / 10 });
		}
		return queued;
	}

	async function applyHistory(action) {
		if ((action !== 'undo' && action !== 'redo') || !state.sessionId || state.historyPending) return null;
		if (action === 'undo' && !state.clientHistory.length || action === 'redo' && !state.clientRedo.length) return null;
		state.historyPending = true;
		try {
			if (action === 'undo') state.clientRedo.push(state.clientHistory.pop());
			else state.clientHistory.push(state.clientRedo.pop());
			rebuildPersistenceQueueFromHistory();
			const operations = historyOperations();
			const renderer = clientRenderer();
			if (state.clientRenderReady && renderer?.isRenderModelReady?.()) {
				// replayOperations mutates the main TS document synchronously and paints in Worker asynchronously.
				const rendered = renderer.replayOperations(operations);
				syncTopologyFromClientRenderer();
				state.localPreviewOperations = operations
					.filter((operation) => !clientRenderedOperation(operation.type))
					.map((operation) => ({ id: ++state.localOperationCounter, command: operation, serverRevision: null }));
				redrawOptimisticMap();
				void rendered.catch((error) => clientLog('CLIENT_RENDERER_LOGGING', 'history:render-error', { error: String(error) }));
			}
			state.canUndo = state.clientHistory.length > 0;
			state.canRedo = state.clientRedo.length > 0;
			state.dirty = true;
			setStatus(label('unsaved'));
			renderHistoryControls();
			return { ok: true, changed: true, local: true };
		} finally {
			state.historyPending = false;
			renderHistoryControls();
		}
	}

	function beginHistoryGesture() {
		state.historyCounter += 1;
		state.historyGroup = `${Date.now()}-${state.historyCounter}`;
	}

	function nextOptimisticToken() {
		state.optimisticTokenCounter += 1;
		return `terrain-${Date.now()}-${state.optimisticTokenCounter}`;
	}

	function addTerrainGestureSample(gesture, point) {
		if (gesture.points.length >= MAX_TERRAIN_STROKE_POINTS) return;
		gesture.points.push([point.x, point.y]);
		gesture.lastPoint = point;
		if (!topologyReady()) return;
		const polygons = selectTopologyPolygons(point, gesture.radius);
		polygons.forEach((polygon) => gesture.centerIds.add(polygon.index));
		// Keep pointer-move O(selected cells): painting the overlay is immediate. The
		// expensive map rebuild happens once, after the completed stroke, in Worker.
		addOptimisticPolygons(polygons, gesture.mode, gesture.token);
	}

	function startTerrainGesture(point) {
		const token = nextOptimisticToken();
		const optimisticCommit = {
			kind: 'terrain',
			token,
			mode: state.terrainMode,
			centerIds: new Set()
		};
		const gesture = {
			token,
			mode: state.terrainMode,
			radius: state.terrainRadius / 2,
			points: [],
			centerIds: optimisticCommit.centerIds,
			optimisticCommit,
			lastPoint: null,
			startedAt: performance.now()
		};
		state.terrainOptimisticCommits.set(token, optimisticCommit);
		state.terrainGesture = gesture;
		addTerrainGestureSample(gesture, point);
		clientLog('GESTURE_BATCH_LOGGING', 'terrain:start', {
			token: gesture.token,
			mode: gesture.mode,
			radius: gesture.radius
		});
	}

	function appendTerrainGesture(point) {
		const gesture = state.terrainGesture;
		if (!gesture) return;
		const previous = gesture.lastPoint;
		if (!previous) {
			addTerrainGestureSample(gesture, point);
			return;
		}
		const distance = Math.hypot(point.x - previous.x, point.y - previous.y);
		const spacing = Math.max(3, gesture.radius * 0.42);
		if (distance < spacing) return;
		const steps = Math.min(
			Math.ceil(distance / spacing),
			MAX_TERRAIN_STROKE_POINTS - gesture.points.length
		);
		for (let step = 1; step <= steps; step += 1) {
			const ratio = step / steps;
			addTerrainGestureSample(gesture, {
				x: previous.x + (point.x - previous.x) * ratio,
				y: previous.y + (point.y - previous.y) * ratio
			});
		}
	}

	async function finishTerrainGesture() {
		const gesture = state.terrainGesture;
		state.terrainGesture = null;
		if (!gesture?.points.length) return;
		const optimisticCommit = gesture.optimisticCommit;
		clientLog('GESTURE_BATCH_LOGGING', 'terrain:flush', {
			token: gesture.token,
			pointCount: gesture.points.length,
			optimisticCenterCount: gesture.centerIds.size,
			drawDurationMs: Math.round(performance.now() - gesture.startedAt)
		});
		await sendEdit(
			{
				type: 'terrain.stroke',
				mode: gesture.mode,
				radius: gesture.radius,
				points: gesture.points,
				clientCenterIds: [...gesture.centerIds]
			},
			false,
			{ optimisticCommit, immediate: true }
		);
	}

	function cancelTerrainGesture() {
		const gesture = state.terrainGesture;
		state.terrainGesture = null;
		if (!gesture) return;
		settleOptimisticCommit(gesture.optimisticCommit, false);
		clientLog('GESTURE_BATCH_LOGGING', 'terrain:cancel', {
			token: gesture.token,
			pointCount: gesture.points.length
		});
	}

	function iconBrushKind() {
		if (state.iconMode === 'erase') return 'erase';
		if (state.selectedAsset?.type === 'trees') return 'trees';
		return null;
	}

	function addIconGestureSample(gesture, point) {
		if (gesture.points.length >= MAX_ICON_STROKE_POINTS) return;
		gesture.points.push([point.x, point.y]);
		gesture.lastPoint = point;
		if (!topologyReady()) return;
		const polygons = selectTopologyPolygons(point, gesture.radius);
		polygons.forEach((polygon) => gesture.centerIds.add(polygon.index));
		addOptimisticPolygons(polygons, gesture.mode, gesture.token);
	}

	function startIconGesture(point) {
		const mode = iconBrushKind();
		if (!mode) return;
		const gesture = {
			token: `icon-${Date.now()}-${++state.optimisticTokenCounter}`,
			mode,
			radius: state.treeRadius / 2,
			points: [],
			centerIds: new Set(),
			lastPoint: null,
			startedAt: performance.now(),
			asset: state.selectedAsset ? { ...state.selectedAsset } : null,
			density: state.treeDensity / 10
		};
		state.iconGesture = gesture;
		addIconGestureSample(gesture, point);
		clientLog('GESTURE_BATCH_LOGGING', 'icons:start', {
			token: gesture.token,
			mode,
			radius: gesture.radius
		});
	}

	function appendIconGesture(point) {
		const gesture = state.iconGesture;
		if (!gesture) return;
		const previous = gesture.lastPoint;
		if (!previous) {
			addIconGestureSample(gesture, point);
			return;
		}
		const distance = Math.hypot(point.x - previous.x, point.y - previous.y);
		const spacing = Math.max(3, gesture.radius * 0.42);
		if (distance < spacing) return;
		const steps = Math.min(
			Math.ceil(distance / spacing),
			MAX_ICON_STROKE_POINTS - gesture.points.length
		);
		for (let step = 1; step <= steps; step += 1) {
			const ratio = step / steps;
			addIconGestureSample(gesture, {
				x: previous.x + (point.x - previous.x) * ratio,
				y: previous.y + (point.y - previous.y) * ratio
			});
		}
	}

	async function finishIconGesture() {
		const gesture = state.iconGesture;
		state.iconGesture = null;
		if (!gesture?.points.length) return;
		const optimisticCommit = {
			kind: 'icons',
			token: gesture.token,
			mode: gesture.mode,
			centerIds: [...gesture.centerIds]
		};
		const command =
			gesture.mode === 'erase'
				? { type: 'relief.erase.stroke', radius: gesture.radius, points: gesture.points, clientCenterIds: [...gesture.centerIds] }
				: {
						type: 'trees.stroke',
						radius: gesture.radius,
						points: gesture.points,
						artPack: gesture.asset?.artPack,
						treeType: gesture.asset?.group,
						previewIconName: gesture.asset?.name,
						clientImageBase64: gesture.asset?.imageBase64 || '',
						density: gesture.density,
						clientCenterIds: [...gesture.centerIds]
					};
		clientLog('GESTURE_BATCH_LOGGING', 'icons:flush', {
			token: gesture.token,
			mode: gesture.mode,
			pointCount: gesture.points.length,
			optimisticCenterCount: gesture.centerIds.size,
			drawDurationMs: Math.round(performance.now() - gesture.startedAt)
		});
		await sendEdit(command, false, { optimisticCommit, immediate: true });
	}

	function cancelIconGesture() {
		const gesture = state.iconGesture;
		state.iconGesture = null;
		if (!gesture) return;
		settleOptimisticCommit(
			{
				kind: 'icons',
				token: gesture.token,
				centerIds: [...gesture.centerIds],
				mode: gesture.mode
			},
			false
		);
		clientLog('GESTURE_BATCH_LOGGING', 'icons:cancel', {
			token: gesture.token,
			pointCount: gesture.points.length
		});
	}

	async function finishBoundary() {
		if (state.boundaryPoints.length < 2) {
			state.boundaryPoints = [];
			renderOverlay();
			return;
		}
		const points = state.boundaryPoints;
		window.clearTimeout(pathPreviewTimer);
		pathPreviewVersion += 1;
		queuedPathPreview = null;
		state.boundaryPoints = [];
		state.pathPreviewPoints = [];
		state.pathPreviewPolygons = [];
		state.pathPreviewEdges = [];
		renderOverlay();
		await sendEdit({
			type:
				state.provinceMode === 'boundaryErase' ? 'region.boundary.erase' : 'region.boundary.draw',
			points,
			radius: state.boundaryRadius,
			color: state.regionColor
		}, false, { immediate: true });
	}

	async function finishIslandLasso() {
		if (state.boundaryPoints.length < 3) {
			state.boundaryPoints = [];
			state.pathPreviewPoints = [];
			state.pathPreviewPolygons = [];
			state.pathPreviewEdges = [];
			renderOverlay();
			return;
		}
		const points = state.boundaryPoints;
		window.clearTimeout(pathPreviewTimer);
		pathPreviewVersion += 1;
		queuedPathPreview = null;
		state.boundaryPoints = [];
		state.pathPreviewPoints = [];
		state.pathPreviewPolygons = [];
		state.pathPreviewEdges = [];
		renderOverlay();
		await sendEdit({ type: 'region.islands.lasso', points, color: state.regionColor }, false, { immediate: true });
	}

	async function regionAt(point) {
		if (state.provinceMode === 'pick') {
			const picked = clientRenderer()?.regionAtProjectPoint?.(point.x, point.y);
			if (!picked) { setStatus(label('genericError')); return; }
			setRegionColor(picked.color);
			byId('regionStatus').textContent = label('selectedRegion', { id: picked.regionId });
			return;
		}
		await sendEdit({ type: 'region.paint', x: point.x, y: point.y, color: state.regionColor }, false, { immediate: true });
	}

	async function finishLine() {
		if (state.linePoints.length < 2) {
			state.linePoints = [];
			renderOverlay();
			return;
		}
		const points = state.linePoints;
		window.clearTimeout(pathPreviewTimer);
		pathPreviewVersion += 1;
		queuedPathPreview = null;
		state.linePoints = [];
		state.pathPreviewPoints = [];
		state.pathPreviewPolygons = [];
		state.pathPreviewEdges = [];
		renderOverlay();
		await sendEdit({
			type: `${state.lineType}.${state.lineMode}`,
			points,
			radius: state.lineRadius,
			width: state.lineWidth
		}, false, { immediate: true });
	}

	async function pickText(point) {
		const text = clientRenderer()?.textAtProjectPoint?.(point.x, point.y) || null;
		state.selectedText = text;
		state.textDragPoint = null;
		if (text) {
			byId('textValue').value = text.text;
			setTextTypeValue(text.textType);
			byId('deleteText').disabled = false;
			renderOverlay();
			return;
		}
		byId('deleteText').disabled = true;
		beginInlineText(point);
	}

	function beginInlineText(point) {
		const client = projectToClient(point);
		inlineText.hidden = false;
		inlineText.value = '';
		inlineText.dataset.x = String(point.x);
		inlineText.dataset.y = String(point.y);
		inlineText.style.left = `${Math.min(window.innerWidth - 240, Math.max(12, client.x))}px`;
		inlineText.style.top = `${Math.min(window.innerHeight - 52, Math.max(12, client.y))}px`;
		inlineText.placeholder = label('textPlaceholder');
		inlineText.focus();
	}

	function cancelInlineText() {
		inlineText.hidden = true;
		inlineText.value = '';
		delete inlineText.dataset.x;
		delete inlineText.dataset.y;
	}

	async function commitInlineText() {
		if (inlineText.hidden) return;
		const value = inlineText.value.trim();
		const x = Number(inlineText.dataset.x);
		const y = Number(inlineText.dataset.y);
		inlineText.hidden = true;
		if (!value) return;
		await sendEdit({
			type: 'text.add',
			x,
			y,
			text: value,
			textType: byId('textType').value || 'Other_mountains'
		}, false, { immediate: true });
		state.selectedText = clientRenderer()?.textAtProjectPoint?.(x, y) || null;
		if (state.selectedText) {
			byId('textValue').value = state.selectedText.text;
			setTextTypeValue(state.selectedText.textType);
			byId('deleteText').disabled = false;
		}
	}

	async function updateSelectedText(patch = {}) {
		if (!state.selectedText) return;
		const command = {
			type: 'text.update',
			index: state.selectedText.index,
			x: patch.x ?? state.selectedText.x,
			y: patch.y ?? state.selectedText.y,
			text: patch.text ?? (byId('textValue').value.trim() || state.selectedText.text),
			textType: patch.textType ?? byId('textType').value
		};
		state.selectedText = { ...state.selectedText, ...command };
		await sendEdit(command, Boolean(patch.x !== undefined));
		renderOverlay();
	}

	async function deleteSelectedText() {
		if (!state.selectedText) return;
		await sendEdit({
			type: 'text.delete',
			index: state.selectedText.index,
			previewX: state.selectedText.x,
			previewY: state.selectedText.y,
			previewText: state.selectedText.text
		});
		state.selectedText = null;
		state.textDragPoint = null;
		byId('deleteText').disabled = true;
		byId('textValue').value = '';
		renderOverlay();
	}

	async function loadIconAssets() {
		if (!state.sessionId || state.iconAssets || state.iconsLoading) return;
		state.iconsLoading = true;
		byId('iconLibrary').textContent = label('opening');
		try {
			state.iconAssets = await postJson('/editor/api/assets/icons', { sessionId: state.sessionId });
			renderIconLibrary();
		} catch {
			byId('iconLibrary').textContent = label('genericError');
		} finally {
			state.iconsLoading = false;
		}
	}

	function renderIconLibrary() {
		const library = byId('iconLibrary');
		library.replaceChildren();
		const allowed = ['mountains', 'sand', 'trees', 'cities'];
		allowed.forEach((type) => {
			const data = state.iconAssets?.types?.find((entry) => entry.type === type);
			if (!data) return;
			const section = document.createElement('details');
			section.className = 'icon-category';
			section.open = true;
			const heading = document.createElement('summary');
			heading.textContent = label(type);
			const grid = document.createElement('div');
			grid.className = 'icon-grid';
			const assets =
				type === 'trees'
					? data.groups.flatMap((group) =>
							group.icons.slice(0, 1).map((name) => ({ type, group: group.id, name }))
						)
					: data.groups.flatMap((group) =>
							group.icons.map((name) => ({ type, group: group.id, name }))
						);
			assets.forEach((asset) => {
				const button = document.createElement('button');
				button.type = 'button';
				button.className = 'icon-tile';
				button.setAttribute('aria-label', `${label(type)}: ${asset.name}`);
				const image = document.createElement('img');
				image.alt = '';
				image.loading = 'lazy';
				image.dataset.asset = JSON.stringify(asset);
				button.append(image);
				button.onclick = () => {
					state.selectedAsset = { ...asset, artPack: state.iconAssets.artPack };
					library
						.querySelectorAll('.icon-tile')
						.forEach((tile) => tile.classList.toggle('active', tile === button));
					byId('treeDensityField').hidden = type !== 'trees';
					byId('treeRadiusField').hidden = state.iconMode !== 'erase' && type !== 'trees';
					if (state.cursorPoint) updateBrushFeedback(state.cursorPoint);
				};
				grid.append(button);
				void loadIconPreview(image, asset);
			});
			section.append(heading, grid);
			library.append(section);
		});
		if (!library.children.length) library.textContent = label('emptyIcons');
	}

	async function loadIconPreview(image, asset) {
		try {
			const response = await fetch('/editor/api/assets/icon-preview', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					sessionId: state.sessionId,
					type: asset.type,
					group: asset.group,
					name: asset.name
				})
			});
			if (!response.ok) return;
			const blob = await response.blob();
			const bytes = new Uint8Array(await blob.arrayBuffer());
			let binary = '';
			for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
			asset.imageBase64 = btoa(binary);
			const url = URL.createObjectURL(blob);
			image.onload = () => {
				state.iconPreviewCache.set(
					`${asset.type}:${state.iconAssets?.artPack || ''}:${asset.group}:${asset.name}`,
					image
				);
				URL.revokeObjectURL(url);
			};
			image.src = url;
		} catch {
			// Missing preview leaves a neutral tile; placement data remains valid.
		}
	}

	function iconAt(point) {
		if (state.iconMode === 'erase')
			return sendEdit(
				{ type: 'relief.erase', x: point.x, y: point.y, radius: state.treeRadius / 2 },
				true
			);
		if (!state.selectedAsset) return Promise.resolve();
		const asset = state.selectedAsset;
		if (asset?.type === 'trees') {
			const selected = topologyReady() ? selectTopologyPolygons(point, state.treeRadius / 2) : [];
			return sendEdit(
				{
					type: state.iconMode === 'place' ? 'trees.center.set' : 'trees.center.clear',
					x: point.x,
					y: point.y,
					radius: state.treeRadius / 2,
					artPack: asset.artPack,
					treeType: asset.group,
					previewIconName: asset.name,
					clientImageBase64: asset.imageBase64 || '',
					density: state.treeDensity / 10,
					clientCenterIds: selected.map((polygon) => polygon.index)
				},
				true
			);
		}
		return sendEdit(
			{
				type: 'icon.center.set',
				x: point.x,
				y: point.y,
				iconKind: asset.type,
				artPack: asset.artPack,
				groupId: asset.group,
				iconName: asset.name,
				clientImageBase64: asset.imageBase64 || ''
			},
			true
		);
	}

	function openGenerationDialog(blank) {
		if (!state.sessionId) return;
		state.generationBlank = blank;
		byId('generationDialogTitle').textContent = label(blank ? 'blankTitle' : 'generateTitle');
		byId('regionCountOptions').hidden = blank;
		byId('regionCountField').hidden = blank || !byId('customRegionCount').checked;
		byId('generationDialog').showModal();
	}

	const PHASE_PROGRESS = {
		creatingMap: 3,
		lowMemory: 6,
		graph: 12,
		backgroundImage: 20,
		icons: 30,
		mountains: 36,
		dunes: 41,
		trees: 46,
		cities: 50,
		land: 56,
		shores: 61,
		rivers: 66,
		ocean: 70,
		waves: 74,
		roads: 78,
		drawIcons: 82,
		text: 87,
		border: 91,
		grunge: 94,
		grungeJob: 95,
		frayedEdgesJob: 96,
		frayedEdges: 98,
		done: 100
	};

	async function generateMap(size) {
		const startedAt = performance.now();
		const sessionId = state.sessionId;
		if (!sessionId) return;
		await whenEditorIdle();
		if (state.sessionId !== sessionId) return;
		const useCustomRegionCount = !state.generationBlank && byId('customRegionCount').checked;
		const regionCountInput = byId('regionCount');
		if (useCustomRegionCount && !regionCountInput.reportValidity()) return;
		const runtime = clientProjectRuntime();
		if (!runtime) { setStatus(label('genericError')); return; }
		const regionCount = useCustomRegionCount ? Number(regionCountInput.value) : null;
		const workspaceRequestId = ++state.workspaceRequestId;
		clearClientRenderer();
		syncClientRendererSession();
		byId('generationDialog').close();
		showLoading(label('generating'), label('phaseStarting'), 5);
		try {
			const result = await runtime.create(size, state.generationBlank, state.projectName, { regionCount, locale: state.locale || FALLBACK_LOCALE });
			if (workspaceRequestId !== state.workspaceRequestId) return;
			setLoadingProgress(65);
			state.historyGroup = null;
			clearOperationQueue();
			resetTopology();
			clearOptimisticState();
			state.clientHistory = [];
			state.clientRedo = [];
			state.hasFit = false;
			await loadClientProject(result, { resetView: true });
			if (workspaceRequestId !== state.workspaceRequestId) return;
			publishProjectThumbnail(true);
			state.dirty = true;
			setStatus(label('unsaved'));
			clientLog('GENERATION_LOGGING', 'project:generate:complete', {
				durationMs: Math.round((performance.now() - startedAt) * 10) / 10, requestedRegionCount: regionCount,
				generatedRegionCount: result.model?.metadata?.generatedRegionCount ?? null,
				generatedMountainCount: result.model?.metadata?.generatedMountainCount ?? 0, generatedForestCount: result.model?.metadata?.generatedForestCount ?? 0,
				generatedCityCount: result.model?.metadata?.generatedCityCount ?? 0, generatedRiverCount: result.model?.metadata?.generatedRiverCount ?? 0,
				generatedRoadCount: result.model?.metadata?.generatedRoadCount ?? 0, generatedTextCount: result.model?.metadata?.generatedTextCount ?? 0
			});
		} catch (error) {
			clientLog('GENERATION_LOGGING', 'project:generate:error', { error: String(error), durationMs: Math.round((performance.now() - startedAt) * 10) / 10 });
			if (workspaceRequestId === state.workspaceRequestId) setStatus(label('genericError'));
		} finally {
			if (workspaceRequestId === state.workspaceRequestId) hideLoading();
		}
	}

	async function readSse(stream, onEvent) {
		const reader = stream.getReader();
		const decoder = new TextDecoder();
		let buffer = '';
		try {
			while (true) {
				const { done, value } = await reader.read();
				buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
				let boundary;
				while ((boundary = buffer.indexOf('\n\n')) >= 0) {
					const block = buffer.slice(0, boundary);
					buffer = buffer.slice(boundary + 2);
					let event = 'message';
					const data = [];
					block.split(/\r?\n/).forEach((line) => {
						if (line.startsWith('event:')) event = line.slice(6).trim();
						if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
					});
					if (data.length && onEvent(event, data.join('\n')) === false) {
						await reader.cancel();
						return;
					}
				}
				if (done) break;
			}
		} finally {
			reader.releaseLock();
		}
	}

	function panBy(dx, dy) {
		if (!state.hasFit) return;
		state.panX += dx;
		state.panY += dy;
		applyTransform();
	}

	document.querySelectorAll('[data-tool-button]').forEach((button) => {
		button.onclick = () => setTool(button.dataset.toolButton);
	});
	byId('backLink').onclick = (event) => {
		event.preventDefault();
		postParent('nortantis:back');
	};
	byId('createProjectForm').onsubmit = (event) => {
		event.preventDefault();
		const name = byId('newProjectName').value.trim() || label('defaultProjectName');
		state.allowNextProjectOpen = true;
		postParent('nortantis:project-create', { name });
		byId('newProjectName').value = '';
	};
	byId('confirmProjectDelete').onclick = () => {
		const project = state.deleteProjectCandidate;
		if (!project) return;
		closeDeleteProjectDialog();
		postParent('nortantis:project-delete', { projectId: project.id });
	};
	byId('deleteProjectDialog').addEventListener('close', () => {
		state.deleteProjectCandidate = null;
	});
	byId('renameProjectForm').onsubmit = (event) => {
		event.preventDefault();
		const project = state.renameProjectCandidate;
		const name = byId('renameProjectName').value.trim();
		if (!project || !name) return;
		closeRenameProjectDialog();
		postParent('nortantis:project-rename', { projectId: project.id, name });
	};
	document.querySelectorAll('[data-rename-close]').forEach((button) => {
		button.onclick = () => closeRenameProjectDialog();
	});
	byId('renameProjectDialog').addEventListener('close', () => {
		state.renameProjectCandidate = null;
	});
	byId('saveProject').onclick = () => void saveProject();
	byId('exportProject').onclick = () => void exportProject();
	byId('generateMap').onclick = () => openGenerationDialog(false);
	byId('generateBlank').onclick = () => openGenerationDialog(true);
	byId('customRegionCount').onchange = () => {
		byId('regionCountField').hidden = !byId('customRegionCount').checked;
	};
	document.querySelectorAll('[data-generation-size]').forEach((button) => {
		button.onclick = () => void generateMap(Number(button.dataset.generationSize));
	});
	byId('landMode').onclick = () => {
		state.terrainMode = 'land';
		byId('landMode').classList.add('active');
		byId('waterMode').classList.remove('active');
	};
	byId('waterMode').onclick = () => {
		state.terrainMode = 'water';
		byId('waterMode').classList.add('active');
		byId('landMode').classList.remove('active');
	};
	byId('terrainRadius').oninput = (event) => {
		state.terrainRadius = Number(event.target.value);
		byId('terrainRadiusValue').value = String(state.terrainRadius);
		if (state.cursorPoint) updateBrushFeedback(state.cursorPoint);
	};
	function setProvinceMode(mode) {
		state.provinceMode = mode;
		window.clearTimeout(pathPreviewTimer);
		pathPreviewVersion += 1;
		queuedPathPreview = null;
		state.boundaryPoints = [];
		state.pathPreviewPoints = [];
		state.pathPreviewPolygons = [];
		state.pathPreviewEdges = [];
		state.drawing = false;
		['regionPaint', 'regionPick', 'islandLasso', 'boundaryDraw', 'boundaryErase'].forEach((id) =>
			byId(id).classList.toggle(
				'active',
				id ===
					{
						paint: 'regionPaint',
						pick: 'regionPick',
						lasso: 'islandLasso',
						boundaryDraw: 'boundaryDraw',
						boundaryErase: 'boundaryErase'
					}[mode]
			)
		);
		byId('regionStatus').textContent = label(mode === 'lasso' ? 'islandLassoHint' : 'regionHint');
		renderOverlay();
	}
	byId('boundaryDraw').onclick = () => setProvinceMode('boundaryDraw');
	byId('boundaryErase').onclick = () => setProvinceMode('boundaryErase');
	byId('boundaryRadius').oninput = (event) => {
		state.boundaryRadius = Number(event.target.value);
		byId('boundaryRadiusValue').value = String(state.boundaryRadius);
		if (state.cursorPoint) updateBrushFeedback(state.cursorPoint);
	};
	byId('regionPaint').onclick = () => setProvinceMode('paint');
	byId('regionPick').onclick = () => setProvinceMode('pick');
	byId('islandLasso').onclick = () => setProvinceMode('lasso');
	byId('regionColorTrigger').onclick = () => {
		if (regionColorPickerIsOpen()) closeRegionColorPicker();
		else openRegionColorPicker();
	};
	const regionColorSurface = byId('regionColorSurface');
	const regionColorHue = byId('regionColorHue');
	regionColorSurface.onpointerdown = (event) => {
		event.preventDefault();
		regionColorSurface.setPointerCapture(event.pointerId);
		updateRegionColorSurfaceFromPointer(event);
	};
	regionColorSurface.onpointermove = (event) => {
		if (regionColorSurface.hasPointerCapture(event.pointerId))
			updateRegionColorSurfaceFromPointer(event);
	};
	regionColorSurface.onkeydown = (event) => {
		const step = event.shiftKey ? 10 : 1;
		if (event.key === 'ArrowLeft') setRegionColorFromHsv({ s: state.regionSaturation - step });
		else if (event.key === 'ArrowRight')
			setRegionColorFromHsv({ s: state.regionSaturation + step });
		else if (event.key === 'ArrowUp') setRegionColorFromHsv({ v: state.regionBrightness + step });
		else if (event.key === 'ArrowDown') setRegionColorFromHsv({ v: state.regionBrightness - step });
		else return;
		event.preventDefault();
	};
	regionColorHue.onpointerdown = (event) => {
		event.preventDefault();
		regionColorHue.setPointerCapture(event.pointerId);
		updateRegionColorHueFromPointer(event);
	};
	regionColorHue.onpointermove = (event) => {
		if (regionColorHue.hasPointerCapture(event.pointerId)) updateRegionColorHueFromPointer(event);
	};
	regionColorHue.onkeydown = (event) => {
		const step = event.shiftKey ? 10 : 1;
		if (event.key === 'ArrowLeft' || event.key === 'ArrowDown')
			setRegionColorFromHsv({ h: state.regionHue - step });
		else if (event.key === 'ArrowRight' || event.key === 'ArrowUp')
			setRegionColorFromHsv({ h: state.regionHue + step });
		else if (event.key === 'Home') setRegionColorFromHsv({ h: 0 });
		else if (event.key === 'End') setRegionColorFromHsv({ h: 360 });
		else return;
		event.preventDefault();
	};
	byId('regionColorHex').onblur = () => commitRegionColorInput();
	byId('regionColorHex').onkeydown = (event) => {
		if (event.key === 'Enter') {
			event.preventDefault();
			if (commitRegionColorInput()) closeRegionColorPicker({ restore: true });
		}
		if (event.key === 'Escape') {
			event.preventDefault();
			byId('regionColorHex').value = state.regionColor.toUpperCase();
			closeRegionColorPicker({ restore: true });
		}
	};
	function setLineType(type) {
		state.lineType = type;
		byId('roadType').classList.toggle('active', type === 'road');
		byId('riverType').classList.toggle('active', type === 'river');
		byId('riverWidthField').hidden = type !== 'river';
	}
	function setLineMode(mode) {
		state.lineMode = mode;
		byId('lineDraw').classList.toggle('active', mode === 'draw');
		byId('lineErase').classList.toggle('active', mode === 'erase');
	}
	byId('roadType').onclick = () => setLineType('road');
	byId('riverType').onclick = () => setLineType('river');
	byId('lineDraw').onclick = () => setLineMode('draw');
	byId('lineErase').onclick = () => setLineMode('erase');
	byId('riverWidth').oninput = (event) => {
		state.lineWidth = Number(event.target.value);
		byId('riverWidthValue').value = String(state.lineWidth);
	};
	byId('lineRadius').oninput = (event) => {
		state.lineRadius = Number(event.target.value);
		byId('lineRadiusValue').value = String(state.lineRadius);
		if (state.cursorPoint) updateBrushFeedback(state.cursorPoint);
	};
	byId('textValue').onchange = () =>
		void updateSelectedText({ text: byId('textValue').value.trim() });
	byId('textTypeTrigger').onclick = () => {
		const isOpen = byId('textTypeDropdown').dataset.open === 'true';
		if (isOpen) closeTextTypeDropdown();
		else openTextTypeDropdown();
	};
	byId('textTypeTrigger').onkeydown = (event) => {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			openTextTypeDropdown({ focusSelected: true });
		}
		if (event.key === 'Escape') closeTextTypeDropdown();
	};
	document.addEventListener('pointerdown', (event) => {
		const dropdown = byId('textTypeDropdown');
		const menu = byId('textTypeMenu');
		if (!dropdown?.contains(event.target) && !menu?.contains(event.target)) closeTextTypeDropdown();

		const colorPicker = byId('regionColorPicker');
		if (regionColorPickerIsOpen() && !colorPicker?.contains(event.target)) closeRegionColorPicker();
	});
	document.querySelector('.tool-panel-scroll')?.addEventListener(
		'scroll',
		() => {
			if (textTypeDropdownIsOpen()) positionTextTypeMenu();
		},
		{ passive: true }
	);
	window.addEventListener('resize', () => {
		if (textTypeDropdownIsOpen()) positionTextTypeMenu();
	});
	byId('themeToggle').onclick = toggleTheme;
	byId('undoEdit').onclick = () => void applyHistory('undo');
	byId('redoEdit').onclick = () => void applyHistory('redo');
	byId('zoomOut').onclick = () => zoomAt(1 / 1.2);
	byId('fitMap').onclick = fit;
	byId('zoomIn').onclick = () => zoomAt(1.2);
	byId('textType').onchange = () => void updateSelectedText({ textType: byId('textType').value });
	byId('deleteText').onclick = () => void deleteSelectedText();
	inlineText.onkeydown = (event) => {
		if (event.key === 'Enter') {
			event.preventDefault();
			void commitInlineText();
		}
		if (event.key === 'Escape') {
			event.preventDefault();
			cancelInlineText();
			canvas.focus({ preventScroll: true });
		}
	};
	inlineText.onblur = () => void commitInlineText();
	byId('iconPlace').onclick = () => {
		if (state.iconGesture) cancelIconGesture();
		state.iconMode = 'place';
		byId('iconPlace').classList.add('active');
		byId('iconErase').classList.remove('active');
		byId('treeRadiusField').hidden = state.selectedAsset?.type !== 'trees';
	};
	byId('iconErase').onclick = () => {
		if (state.iconGesture) cancelIconGesture();
		state.iconMode = 'erase';
		byId('iconErase').classList.add('active');
		byId('iconPlace').classList.remove('active');
		byId('treeRadiusField').hidden = false;
		if (state.cursorPoint) updateBrushFeedback(state.cursorPoint);
	};
	byId('treeDensity').oninput = (event) => {
		state.treeDensity = Number(event.target.value);
		byId('treeDensityValue').value = String(state.treeDensity);
	};
	byId('treeRadius').oninput = (event) => {
		state.treeRadius = Number(event.target.value);
		byId('treeRadiusValue').value = String(state.treeRadius);
		if (state.cursorPoint) updateBrushFeedback(state.cursorPoint);
	};

	canvas.addEventListener('pointerdown', (event) => {
		if (!state.metadata || !state.sessionId) return;
		canvas.focus({ preventScroll: true });
		canvas.setPointerCapture(event.pointerId);
		if (event.button === 1 || state.space) {
			state.panning = true;
			state.lastX = event.clientX;
			state.lastY = event.clientY;
			canvas.classList.add('is-panning');
			return;
		}
		if (event.button !== 0) return;
		const point = mapPoint(event);
		if (!point) return;
		beginHistoryGesture();
		if (state.activeTool === 'terrain') {
			state.drawing = true;
			startTerrainGesture(point);
		}
		updateBrushFeedback(point);
		if (state.activeTool === 'provinces') {
			if (
				state.provinceMode === 'boundaryDraw' ||
				state.provinceMode === 'boundaryErase' ||
				state.provinceMode === 'lasso'
			) {
				window.clearTimeout(pathPreviewTimer);
				pathPreviewVersion += 1;
				queuedPathPreview = null;
				state.pathPreviewPoints = [];
				state.pathPreviewPolygons = [];
				state.pathPreviewEdges = [];
				state.drawing = true;
				state.boundaryPoints = [point];
				renderOverlay();
			} else void regionAt(point);
		}
		if (state.activeTool === 'lines') {
			window.clearTimeout(pathPreviewTimer);
			pathPreviewVersion += 1;
			queuedPathPreview = null;
			state.pathPreviewPoints = [];
			state.pathPreviewPolygons = [];
			state.pathPreviewEdges = [];
			state.drawing = true;
			state.linePoints = [point];
			renderOverlay();
		}
		if (state.activeTool === 'text') {
			if (state.selectedText) {
				const distance = Math.hypot(point.x - state.selectedText.x, point.y - state.selectedText.y);
				if (distance < 100) {
					state.draggingText = true;
					state.textDragPoint = point;
					renderOverlay();
					return;
				}
			}
			void pickText(point);
		}
		if (state.activeTool === 'icons') {
			state.drawing = Boolean(iconBrushKind());
			if (state.drawing) startIconGesture(point);
			else void iconAt(point);
		}
	});

	canvas.addEventListener('pointermove', (event) => {
		if (state.panning) {
			panBy(event.clientX - state.lastX, event.clientY - state.lastY);
			state.lastX = event.clientX;
			state.lastY = event.clientY;
			return;
		}
		const point = mapPoint(event);
		if (!point) return;
		updateBrushFeedback(point);
		if (state.activeTool === 'terrain' && state.drawing) appendTerrainGesture(point);
		if (state.activeTool === 'provinces' && state.drawing) {
			const previous = state.boundaryPoints.at(-1);
			if (!previous || Math.hypot(point.x - previous.x, point.y - previous.y) >= 8) {
				state.boundaryPoints.push(point);
				if (state.provinceMode === 'lasso') {
					if (state.boundaryPoints.length >= 3)
						schedulePathPreview([...state.boundaryPoints], 'region.islands.lasso', 0);
				} else {
					schedulePathPreview(
						[...state.boundaryPoints],
						`region.boundary.${state.provinceMode === 'boundaryErase' ? 'erase' : 'draw'}`,
						state.boundaryRadius
					);
				}
			}
		}
		if (state.activeTool === 'lines' && state.drawing) {
			const previous = state.linePoints.at(-1);
			if (!previous || Math.hypot(point.x - previous.x, point.y - previous.y) >= 8) {
				state.linePoints.push(point);
				schedulePathPreview(
					[...state.linePoints],
					`${state.lineType}.${state.lineMode}`,
					state.lineRadius
				);
			}
		}
		if (state.activeTool === 'text' && state.draggingText) {
			state.textDragPoint = point;
			renderOverlay();
		}
		if (state.activeTool === 'icons' && state.drawing && iconBrushKind()) appendIconGesture(point);
	});

	async function finishPointer() {
		const terrainFinish =
			state.activeTool === 'terrain' && state.drawing ? finishTerrainGesture() : null;
		const iconFinish = state.activeTool === 'icons' && state.drawing ? finishIconGesture() : null;
		if (state.activeTool === 'terrain' || state.activeTool === 'icons') state.drawing = false;
		if (state.activeTool === 'provinces' && state.drawing) {
			if (state.provinceMode === 'lasso') await finishIslandLasso();
			else await finishBoundary();
		}
		if (state.activeTool === 'lines' && state.drawing) await finishLine();
		if (state.activeTool === 'text' && state.draggingText && state.textDragPoint) {
			const point = state.textDragPoint;
			state.selectedText = { ...state.selectedText, x: point.x, y: point.y };
			state.textDragPoint = null;
			await updateSelectedText({ x: point.x, y: point.y });
		}
		state.drawing = false;
		state.draggingText = false;
		state.panning = false;
		state.historyGroup = null;
		canvas.classList.remove('is-panning');
		if (terrainFinish) await terrainFinish;
		if (iconFinish) await iconFinish;
	}
	canvas.addEventListener('pointerup', () => void finishPointer());
	canvas.addEventListener('pointercancel', () => void finishPointer());
	canvas.addEventListener('pointerleave', () => {
		if (state.drawing || state.panning) return;
		state.cursorPoint = null;
		state.brushPolygons = [];
		state.brushEdges = [];
		state.pathPreviewPoints = [];
		state.pathPreviewPolygons = [];
		state.pathPreviewEdges = [];
		window.clearTimeout(pathPreviewTimer);
		pathPreviewVersion += 1;
		queuedPathPreview = null;
		brushSelectionVersion += 1;
		queuedBrushSelection = null;
		renderOverlay();
	});
	canvas.addEventListener('contextmenu', (event) => event.preventDefault());
	canvas.addEventListener(
		'wheel',
		(event) => {
			if (!state.metadata || !map.width) return;
			event.preventDefault();
			zoomAt(event.deltaY < 0 ? 1.1 : 0.9, event.clientX, event.clientY);
		},
		{ passive: false }
	);

	function isTextEditingTarget(target) {
		if (!(target instanceof Element)) return false;
		if (target.isContentEditable) return true;
		if (target instanceof HTMLTextAreaElement) return true;
		if (!(target instanceof HTMLInputElement)) return false;
		return !['button', 'checkbox', 'color', 'file', 'radio', 'range', 'reset', 'submit'].includes(
			target.type
		);
	}

	function matchesPhysicalShortcut(event, code, fallbackKeys = []) {
		const key = String(event.key || '').toLocaleLowerCase();
		return fallbackKeys.includes(key) || event.code === code;
	}

	function historyShortcutAction(event) {
		const key = String(event.key || '').toLocaleLowerCase();
		if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
		if (key === 'y') return 'redo';
		if (event.code === 'KeyZ') return event.shiftKey ? 'redo' : 'undo';
		if (event.code === 'KeyY') return 'redo';
		return null;
	}

	window.addEventListener(
		'keydown',
		(event) => {
			const commandKey = event.ctrlKey || event.metaKey;
			const editingText = isTextEditingTarget(event.target);
			if (commandKey && matchesPhysicalShortcut(event, 'KeyS', ['s', 'ы'])) {
				event.preventDefault();
				void saveProject();
				return;
			}
			const historyAction = commandKey && !editingText ? historyShortcutAction(event) : null;
			if (historyAction) {
				event.preventDefault();
				void applyHistory(historyAction);
				return;
			}
			if (editingText || event.target instanceof HTMLSelectElement) return;
			if (event.code === 'Space') {
				state.space = true;
				event.preventDefault();
			}
			const step = event.shiftKey ? 72 : 32;
			if (event.code === 'ArrowUp' || event.code === 'KeyW') panBy(0, step);
			if (event.code === 'ArrowDown' || event.code === 'KeyS') panBy(0, -step);
			if (event.code === 'ArrowLeft' || event.code === 'KeyA') panBy(step, 0);
			if (event.code === 'ArrowRight' || event.code === 'KeyD') panBy(-step, 0);
		},
		{ capture: true }
	);

	window.addEventListener('keyup', (event) => {
		if (event.code === 'Space') state.space = false;
	});
	window.addEventListener('blur', () => {
		state.space = false;
		state.panning = false;
		canvas.classList.remove('is-panning');
	});
	window.addEventListener('resize', () => {
		if (!state.hasFit) fit();
		else applyTransform();
	});
	window.addEventListener('storage', (event) => {
		if (event.key === THEME_STORAGE_KEY) applyTheme(event.newValue, { persist: false });
	});
	window.addEventListener('message', (event) => {
		if (event.source !== parent || !event.data || typeof event.data !== 'object') return;
		if (event.data.type === 'nortantis:host-state') {
			applyTheme(event.data.theme, { persist: false });
			state.host = { ...state.host, ...event.data.state };
			if (state.host.exporting) state.exportHostStarted = true;
			else if (state.exportHostStarted) {
				state.exportPreparing = false;
				state.exportHostStarted = false;
			}
			const activeProject = state.host.projects.find((project) => project.id === state.sessionId);
			if (activeProject) state.projectName = activeProject.name;
			renderHostState();
			void applyLocale(event.data.locale).then(() => {
				if (!state.host.projects.length && state.sessionId) clearWorkspace();
				else if (!state.host.projects.length) emptyWorkspace.hidden = false;
			});
		}
		if (event.data.type === 'nortantis:open' && state.allowNextProjectOpen) {
			state.allowNextProjectOpen = false;
			void openProject(event.data);
		}
	});

	applyTheme(readStoredTheme(), { persist: false });
	void Promise.all([applyLocale(FALLBACK_LOCALE), loadRuntimeConfig()]).finally(() => postParent('nortantis:ready'));
})();
