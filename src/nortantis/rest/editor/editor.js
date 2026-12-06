(() => {
	'use strict';

	const assetRoot = new URL('.', document.currentScript.src).pathname;
	const browserResolutionScale = (Number(document.documentElement.dataset.browserResolutionPercent) || 100) / 100;
	const browserLogging = JSON.parse(document.getElementById('editor-logging')?.textContent || '{}');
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
	const WASM_LOG_PREFIX = '[nortantis-teavm-client]';
	const wasmRuntime = {
		worker: null,
		ready: null,
		capabilities: null,
		requests: new Map(),
		requestCounter: 0,
		sessionId: null,
		synced: false,
		openPromise: null
	};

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
		projectResolution: null,
		metadata: null,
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
		iconGesture: null,
		optimisticCells: new Map(),
		optimisticTokenCounter: 0,
		editPending: false,
		operationQueue: [],
		operationIdleResolvers: [],
		canUndo: false,
		canRedo: false,
		historyGroup: null,
		historyCounter: 0,
		dirty: false,
		allowNextProjectOpen: false,
		previewVersion: 0,
		projectPreviewData: {},
		deleteProjectCandidate: null,
		renameProjectCandidate: null,
		lastHostStatus: '',
		loadingProgress: 0,
		exportPreparing: false,
		exportHostStarted: false,
		workspaceRequestId: 0
	};
	let brushSelectionFrame = 0;
	let brushSelectionContext = null;
	let brushFeedbackStartedAt = null;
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
	const MAX_TERRAIN_STROKE_POINTS = 1024;
	const MAX_ICON_STROKE_POINTS = 1024;

	const byId = (id) => document.getElementById(id);

	const CLIENT_LOG_PREFIXES = {
		TOPOLOGY_LOGGING: '[nortantis-client-topology]',
		OPTIMISTIC_RENDER_LOGGING: '[nortantis-client-optimistic]',
		GESTURE_BATCH_LOGGING: '[nortantis-client-gesture]',
		PATCH_PIPELINE_LOGGING: '[nortantis-client-patch]'
	};

	function clientLoggingEnabled(key) {
		return Boolean(state.metadata?.logging?.[key] ?? browserLogging[key]);
	}

	function clientLog(key, event, details = {}) {
		if (!clientLoggingEnabled(key)) return;
		console.debug(`${CLIENT_LOG_PREFIXES[key] || '[nortantis-client]'} ${event}`, details);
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
		for (const id of styledDropdownIds) closeDropdown(id);
		fillTextTypes();
		fillGenerationSizes();
		fillGenerationArtPacks();
		renderAssetCredits();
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
			hueControl.setAttribute('aria-valuetext', `${Math.round(hue)}В°`);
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
			.forEach((button) => {
				const selected = button.dataset.regionColor === normalized;
				button.classList.toggle('active', selected);
				button.setAttribute('aria-pressed', String(selected));
			});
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
			button.setAttribute('aria-pressed', String(state.regionColor.toLowerCase() === color));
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
		const request = fetch(`${assetRoot}i18n/${encodeURIComponent(locale)}.json`).then((response) => {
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
		return Number.isFinite(size) ? `${family} В· ${Math.round(size)}` : family;
	}

	const styledDropdownIds = ['textType', 'generationSize'];

	function dropdownIsOpen(id) {
		return byId(`${id}Dropdown`)?.dataset.open === 'true';
	}

	function positionDropdownMenu(id) {
		const dropdown = byId(`${id}Dropdown`);
		const menu = byId(`${id}Menu`);
		const trigger = byId(`${id}Trigger`);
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

	function closeDropdown(id, { restoreFocus = false } = {}) {
		const dropdown = byId(`${id}Dropdown`);
		const menu = byId(`${id}Menu`);
		const trigger = byId(`${id}Trigger`);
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

	function openDropdown(id, { focusSelected = false } = {}) {
		const dropdown = byId(`${id}Dropdown`);
		const menu = byId(`${id}Menu`);
		const trigger = byId(`${id}Trigger`);
		const panel = document.querySelector('.tool-panel');
		if (!dropdown || !menu || !trigger || !panel || !menu.children.length) return;
		for (const other of styledDropdownIds) {
			if (other !== id) closeDropdown(other);
		}
		if (menu.parentElement !== panel) panel.append(menu);
		dropdown.dataset.open = 'true';
		menu.hidden = false;
		trigger.setAttribute('aria-expanded', 'true');
		positionDropdownMenu(id);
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

	function handleDropdownOptionKeydown(id, button, event) {
		const options = [...byId(`${id}Menu`).querySelectorAll('.text-style-option')];
		const index = options.indexOf(button);
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const direction = event.key === 'ArrowDown' ? 1 : -1;
			options[(index + direction + options.length) % options.length]?.focus();
		}
		if (event.key === 'Home' || event.key === 'End') {
			event.preventDefault();
			options[event.key === 'Home' ? 0 : options.length - 1]?.focus();
		}
		if (event.key === 'Escape' || event.key === 'Tab') {
			if (event.key === 'Escape') event.preventDefault();
			closeDropdown(id, { restoreFocus: true });
		}
	}

	function fillCompactDropdown(id, entries, onChoose = () => {}) {
		const input = byId(id);
		const menu = byId(`${id}Menu`);
		function choose(value) {
			input.value = entries.some(([key]) => key === value) ? value : entries[0][0];
			byId(`${id}Value`).textContent = entries.find(([key]) => key === input.value)?.[1];
			menu.querySelectorAll('.text-style-option').forEach((option) => {
				option.setAttribute('aria-selected', String(option.dataset.value === input.value));
			});
			onChoose(input.value);
		}
		menu.replaceChildren();
		for (const [value, text] of entries) {
			const button = document.createElement('button');
			button.type = 'button';
			button.className = 'text-style-option';
			button.dataset.value = value;
			button.setAttribute('role', 'option');
			button.textContent = text;
			button.onclick = () => {
				choose(value);
				closeDropdown(id, { restoreFocus: true });
			};
			button.onkeydown = (event) => handleDropdownOptionKeydown(id, button, event);
			menu.append(button);
		}
		choose(input.value);
	}

	let largeMapGenerationCounts = null;
	function fillGenerationSizes() {
		fillCompactDropdown('generationSize', [
			['256', label('generationSizeTiny')], ['512', label('generationSizeSmall')],
			['1024', label('generationSizeMedium')], ['2048', label('generationSizeLarge')]
		], value => {
			const tiny = value === '256';
			const regions = byId('regionCount');
			const magic = byId('generationMagicCount');
			if (tiny && !largeMapGenerationCounts) largeMapGenerationCounts = [regions.value, magic.value];
			regions.max = tiny ? '2' : '20';
			magic.max = tiny ? '2' : '20';
			if (!tiny && largeMapGenerationCounts) {
				[regions.value, magic.value] = largeMapGenerationCounts;
				largeMapGenerationCounts = null;
			}
			if (Number(regions.value) > Number(regions.max)) regions.value = regions.max;
			if (Number(magic.value) > Number(magic.max)) magic.value = magic.max;
			byId('generationMagicCountValue').value = magic.value;
		});
	}

	const fantasyFamilies = {
		west: ['nortantis', 'do-sketch', 'do-engraving', 'do-symbols', 'do-fantasy-ink'],
		east: ['do-japanese', 'do-chinese-ink', 'do-chinese-wash']
	};
	const reliefPacks = {"west": ["nortantis", "do-sketch"], "east": ["do-japanese", "do-chinese-ink", "do-chinese-wash"]};
	const reliefPreviews = {"nortantis": "nortantis/mountains/round", "do-sketch": "do-sketch/mountains/relief", "do-japanese": "do-japanese/mountains/relief", "do-chinese-ink": "do-chinese-ink/mountains/relief", "do-chinese-wash": "do-chinese-wash/mountains/relief"};
	const cityPreviews = {"nortantis": ["nortantis/cities/flat", "nortantis/cities/middle ages"], "do-sketch": ["do-sketch/cities/settlements"], "do-japanese": ["do-japanese/cities/settlements"], "do-chinese-ink": ["do-chinese-ink/cities/settlements"], "do-chinese-wash": ["do-chinese-wash/cities/settlements"], "do-engraving": ["do-engraving/cities/settlements"]};
	const biomePreviews = {"west": {"temperate": "nortantis/trees/deciduous", "taiga": "nortantis/trees/pine", "shrubland": "nortantis/trees/pine", "grassland": "do-sketch/trees/acacia", "tropical": "do-sketch/trees/jungle", "desert": "nortantis/trees/cacti", "marsh": "do-sketch/trees/cattails"}, "east": {"temperate": "do-japanese/trees/cherry", "taiga": "do-japanese/trees/pine", "shrubland": "do-sketch/trees/cypress", "grassland": "do-sketch/trees/acacia", "tropical": "do-japanese/trees/bamboo", "desert": "do-symbols/trees/cacti", "marsh": "do-japanese/trees/willow"}};
	// Paths from the existing asset manifest. No duplicate artwork or WASM requests for these controls.
	const generationPreviews = {
		"do-engraving/cities/magic-temple": "assets/expanded art packs/do-engraving/cities/magic-temple/kmalexander-harrewyen-missions-3 width=24.png",
		"do-japanese/cities/magic-temple": "assets/expanded art packs/do-japanese/cities/magic-temple/moronobu-mokuhanga-cartography-pagoda-2 width=24.png",
		"do-japanese/cities/magic-sacred-rocks": "assets/expanded art packs/do-japanese/cities/magic-sacred-rocks/moronobu-mokuhanga-cartography-rocks-with-trees-72 width=24.png",
		"do-fantasy-ink/cities/magic-stone-circle": "assets/expanded art packs/do-fantasy-ink/cities/magic-stone-circle/handdrawniconpack-ritualstones1 width=24.png",
		"do-fantasy-ink/cities/magic-crystals": "assets/expanded art packs/do-fantasy-ink/cities/magic-crystals/handdrawniconpack-crystal2 width=24.png",
		"do-symbols/cities/magic-ruins": "assets/expanded art packs/do-symbols/cities/magic-ruins/cartographypack-runis width=24.png",
		"do-symbols/cities/magic-pyramid": "assets/expanded art packs/do-symbols/cities/magic-pyramid/cartographypack-pyramid width=24.png",
		"do-symbols/cities/magic-volcano": "assets/expanded art packs/do-symbols/cities/magic-volcano/cartographypack-volcano width=24.png",
		"do-chinese-ink/cities/settlements": "assets/expanded art packs/do-chinese-ink/cities/settlements/zuodong-cartography-building-007 width=28.png",
		"do-chinese-ink/mountains/relief": "assets/expanded art packs/do-chinese-ink/mountains/relief/zuodong-cartography-mountain-001 width=21.png",
		"do-chinese-wash/cities/settlements": "assets/expanded art packs/do-chinese-wash/cities/settlements/qianlong-cartography-uniquebuilding-15 width=28.png",
		"do-chinese-wash/mountains/relief": "assets/expanded art packs/do-chinese-wash/mountains/relief/qianlong-cartography-mountains-25 width=21.png",
		"do-engraving/cities/settlements": "assets/expanded art packs/do-engraving/cities/settlements/kmalexander-harrewyen-missions-2 width=28.png",
		"do-japanese/cities/settlements": "assets/expanded art packs/do-japanese/cities/settlements/moronobu-mokuhanga-cartography-fortress-towers-3 width=28.png",
		"do-japanese/mountains/relief": "assets/expanded art packs/do-japanese/mountains/relief/moronobu-mokuhanga-cartography-mountains-13 width=21.png",
		"do-japanese/trees/bamboo": "assets/expanded art packs/do-japanese/trees/bamboo/moronobu-mokuhanga-cartography-bamboo-2 height=20.png",
		"do-japanese/trees/cherry": "assets/expanded art packs/do-japanese/trees/cherry/moronobu-mokuhanga-cartography-cherry-trees-1 height=20.png",
		"do-japanese/trees/pine": "assets/expanded art packs/do-japanese/trees/pine/moronobu-mokuhanga-cartography-pine-trees-37 height=20.png",
		"do-japanese/trees/willow": "assets/expanded art packs/do-japanese/trees/willow/moronobu-mokuhanga-cartography-willow-trees-1 height=20.png",
		"do-sketch/cities/settlements": "assets/expanded art packs/do-sketch/cities/settlements/myer-settlement-buildings-1 width=28.png",
		"do-sketch/mountains/relief": "assets/expanded art packs/do-sketch/mountains/relief/lumbia-large-mountain-001 width=30.png",
		"do-sketch/trees/acacia": "assets/expanded art packs/do-sketch/trees/acacia/lumbia-acacia-001 height=20.png",
		"do-sketch/trees/cattails": "assets/expanded art packs/do-sketch/trees/cattails/lumbia-cattail-001 height=20.png",
		"do-sketch/trees/cypress": "assets/expanded art packs/do-sketch/trees/cypress/lumbia-cyprus-001 height=20.png",
		"do-sketch/trees/deciduous": "assets/expanded art packs/do-sketch/trees/deciduous/lumbia-maple-001 height=20.png",
		"do-sketch/trees/pine": "assets/expanded art packs/do-sketch/trees/pine/lumbia-pine-001 height=20.png",
		"do-sketch/trees/jungle": "assets/expanded art packs/do-sketch/trees/jungle/lumbia-jungle-001 height=20.png",
		"do-symbols/trees/cacti": "assets/expanded art packs/do-symbols/trees/cacti/cartographypack-cactus height=20.png",
		"nortantis/cities/flat": "assets/installed art pack/cities/flat/farm width=22.png",
		"nortantis/cities/middle ages": "assets/installed art pack/cities/middle ages/walled city width=32.png",
		"nortantis/mountains/round": "assets/installed art pack/mountains/round/round mountain 1.png",
		"nortantis/trees/cacti": "assets/installed art pack/trees/cacti/cactus 1.png",
		"nortantis/trees/deciduous": "assets/installed art pack/trees/deciduous/simple deciduous tree 1.png",
		"nortantis/trees/pine": "assets/installed art pack/trees/pine/simple pine tree 1.png"
	};
	const biomeGroups = {
		temperate: ['TEMPERATE_RAIN_FOREST', 'TEMPERATE_DECIDUOUS_FOREST', 'HIGH_TEMPERATE_DECIDUOUS_FOREST'],
		taiga: ['TAIGA'], shrubland: ['SHRUBLAND'], grassland: ['GRASSLAND'],
		tropical: ['TROPICAL_RAIN_FOREST', 'TROPICAL_SEASONAL_FOREST'],
		desert: ['TEMPERATE_DESERT', 'HIGH_TEMPERATE_DESERT', 'SUBTROPICAL_DESERT'], marsh: ['MARSH']
	};
	const magicTypeChoices = {
		west: [
			['temple', 'magic-temple', 'do-engraving/cities/magic-temple'],
			['stone-circle', 'magic-stone-circle', 'do-fantasy-ink/cities/magic-stone-circle'],
			['crystals', 'magic-crystals', 'do-fantasy-ink/cities/magic-crystals'],
			['ruins', 'magic-ruins', 'do-symbols/cities/magic-ruins'],
			['pyramid', 'magic-pyramid', 'do-symbols/cities/magic-pyramid'],
			['volcano', 'magic-volcano', 'do-symbols/cities/magic-volcano']
		],
		east: [
			['temple', 'magic-temple', 'do-japanese/cities/magic-temple'],
			['stone-circle', 'magic-stone-circle', 'do-japanese/cities/magic-sacred-rocks'],
			['crystals', 'magic-crystals', 'do-fantasy-ink/cities/magic-crystals'],
			['ruins', 'magic-ruins', 'do-symbols/cities/magic-ruins'],
			['pyramid', 'magic-pyramid', 'do-symbols/cities/magic-pyramid'],
			['volcano', 'magic-volcano', 'do-symbols/cities/magic-volcano']
		]
	};
	const vegetationChoices = new Map();
	const magicChoices = new Map();
	const generationChoices = new Map();
	let generationFamily = 'west';
	function generationPreview(key) {
		const image = document.createElement('img');
		image.alt = '';
		image.className = 'generation-preview';
		image.loading = 'lazy';
		image.src = assetRoot + generationPreviews[key].split('/').map(encodeURIComponent).join('/');
		return image;
	}
	function renderArtChoices(containerId, options, selected, onChoose) {
		const multiple = selected instanceof Set;
		const container = byId(containerId);
		container.replaceChildren();
		for (const [value, text, key] of options) {
			if (multiple) {
				const row = document.createElement('label');
				row.className = 'generation-choice';
				const input = document.createElement('input');
				input.type = 'checkbox'; input.checked = selected.has(value);
				input.disabled = input.checked && selected.size === 1;
				row.classList.toggle('is-selected', input.checked);
				const caption = document.createElement('span'); caption.textContent = text;
				row.append(generationPreview(key), caption, input);
				input.onchange = () => {
					if (input.checked) selected.add(value); else selected.delete(value);
					for (const control of container.querySelectorAll('input')) {
						control.disabled = control.checked && selected.size === 1;
						control.parentElement.classList.toggle('is-selected', control.checked);
					}
					onChoose();
				};
				container.append(row);
				continue;
			}
			const button = document.createElement('button');
			button.type = 'button'; button.className = 'generation-choice';
			button.setAttribute('aria-pressed', String(value === selected));
			const caption = document.createElement('span'); caption.textContent = text;
			button.append(generationPreview(key), caption);
			button.onclick = () => {
				onChoose(value);
				// Re-rendered controls must retain keyboard focus.
				byId(containerId).querySelector('[aria-pressed="true"]')?.focus();
			};
			container.append(button);
		}
	}
	function renderMagicChoices(family) {
		const options = magicTypeChoices[family] || [];
		if (!magicChoices.has(family)) magicChoices.set(family, new Set(options.map(([value]) => value)));
		const selected = magicChoices.get(family);
		renderArtChoices('generationMagicTypesList', options.map(([value, labelKey, previewKey]) => [value, label(labelKey), previewKey]), selected, () => {});
	}

	function renderVegetationChoices(family, reliefPack) {
		const container = byId('vegetationBiomeList');
		container.replaceChildren();
		const options = Object.keys(biomeGroups);
		if (!vegetationChoices.has(family)) vegetationChoices.set(family, new Set(options));
		const checked = vegetationChoices.get(family);
		for (const key of options) {
			const row = document.createElement('label');
			row.className = 'toggle-row generation-biome';
			const input = document.createElement('input');
			input.type = 'checkbox'; input.checked = checked.has(key);
			input.onchange = () => input.checked ? checked.add(key) : checked.delete(key);
			const text = document.createElement('span'); text.textContent = label(`biome-${key}`);
			const sketchOverride = family === 'west' && reliefPack === 'do-sketch' ? {
				temperate: 'do-sketch/trees/deciduous', taiga: 'do-sketch/trees/pine', shrubland: 'do-sketch/trees/cypress'
			} : {};
			row.append(generationPreview(sketchOverride[key] || biomePreviews[family][key]), text, input); container.append(row);
		}
	}
	function fillGenerationArtPacks() {
		const available = wasmRuntime.capabilities?.artPacks;
		const hasPack = pack => !Array.isArray(available) || available.includes(pack);
		const families = Object.keys(reliefPacks).filter(family => reliefPacks[family].some(hasPack));
		if (!families.includes(generationFamily)) generationFamily = families[0] || 'west';
		const family = generationFamily;
		const relief = reliefPacks[family].filter(hasPack);
		const cities = [...reliefPacks[family], ...(family === 'west' ? ['do-engraving'] : [])].filter(hasPack)
			.flatMap(pack => cityPreviews[pack].map(key => {
				const group = key.split('/')[2];
				return [key, pack === 'nortantis' ? label(`city-${group}`) : label(`art-${pack}`), key];
			}));
		const choice = generationChoices.get(family) || {};
		const availableSelection = (previous, options) => {
			const valid = new Set(options.filter(key => previous?.has(key)));
			return valid.size ? valid : new Set(options);
		};
		choice.relief = availableSelection(choice.relief, relief);
		choice.city = availableSelection(choice.city, cities.map(([key]) => key));
		generationChoices.set(family, choice);
		renderArtChoices('generationFamilyList', families.map(id => [id, label(`fantasy-${id}`), (id === 'west' && hasPack('nortantis') ? 'nortantis/cities/middle ages' : cityPreviews[reliefPacks[id].find(hasPack)][0])]), family,
			value => { generationFamily = value; fillGenerationArtPacks(); });
		renderArtChoices('generationReliefList', relief.map(pack => [pack, label(`art-${pack}`), reliefPreviews[pack]]), choice.relief,
			() => renderVegetationChoices(family, relief.find(pack => choice.relief.has(pack))));
		renderArtChoices('generationCityList', cities, choice.city, () => {});
		renderVegetationChoices(family, relief.find(pack => choice.relief.has(pack)));
		renderMagicChoices(family);
	}
	function selectedVegetationBiomes(family) {
		const choices = vegetationChoices.get(family);
		return choices ? [...choices].flatMap(key => biomeGroups[key]).join(',') : '';
	}
	function selectedMagicTypes(family) {
		const choices = magicChoices.get(family);
		return choices ? [...choices].join(',') : '';
	}

	const assetCredits = [
		[
			"zuodong-cartography",
			"K. M. Alexander",
			"https://kmalexander.com/2023/01/19/zuodong-a-free-17th-century-brush-set-for-fantasy-maps/",
			"CC0-1.0",
			"https://creativecommons.org/publicdomain/zero/1.0/"
		],
		[
			"qianlong-cartography",
			"K. M. Alexander",
			"https://kmalexander.com/2026/02/02/qianlong-a-free-18th-century-cartography-brush-set-for-fantasy-maps/",
			"CC0-1.0",
			"https://creativecommons.org/publicdomain/zero/1.0/"
		],
		[
			"Harrewyn (KMAlexander)",
			"K. M. Alexander",
			"https://cartographyassets.com/assets/5201/harrewyn-km-alexander/",
			"CC-BY-4.0",
			"https://creativecommons.org/licenses/by/4.0/"
		],
		[
			"HandDrawnIconPack",
			"Limofeus",
			"https://limofeus.itch.io/handdrawniconpack",
			"CC0-1.0",
			"https://creativecommons.org/publicdomain/zero/1.0/"
		],
		[
			"moronobu-mokuhanga-cartography",
			"K. M. Alexander",
			"https://kmalexander.com/2023/12/13/moronobu-mokuhanga-a-free-17th-century-cartography-brush-set-for-fantasy-maps/",
			"CC0-1.0",
			"https://creativecommons.org/publicdomain/zero/1.0/"
		],
		[
			"Lumbia",
			"K. M. Alexander",
			"https://kmalexander.com/2018/12/13/lumbia-a-free-sketchy-cartography-brush-set-for-fantasy-maps",
			"CC0-1.0",
			"https://creativecommons.org/publicdomain/zero/1.0/"
		],
		[
			"myer-settlement",
			"K. M. Alexander",
			"https://kmalexander.com/2025/02/05/myer-a-free-18th-century-settlement-brush-set-for-fantasy-maps/",
			"CC0-1.0",
			"https://creativecommons.org/publicdomain/zero/1.0/"
		],
		[
			"cartographypack",
			"Kenney",
			"https://opengameart.org/content/cartography-pack",
			"CC0-1.0",
			"https://creativecommons.org/publicdomain/zero/1.0/"
		]
	];
	function renderAssetCredits() {
		const list = byId('assetCreditsList');
		list.replaceChildren();
		const creditLink = (text, url) => {
			const link = document.createElement('a');
			link.href = url;
			link.target = '_blank';
			link.rel = 'noopener noreferrer';
			link.textContent = text;
			return link;
		};
		const appendCredit = (name, author, url, license, licenseUrl, note) => {
			const row = document.createElement('tr');
			const nameCell = document.createElement('td');
			nameCell.append(creditLink(name, url));
			const authorCell = document.createElement('td');
			authorCell.textContent = author;
			const licenseCell = document.createElement('td');
			if (licenseUrl) licenseCell.append(creditLink(license, licenseUrl));
			else licenseCell.textContent = license;
			if (note) {
				const detail = document.createElement('small');
				detail.textContent = note;
				licenseCell.append(detail);
			}
			row.append(nameCell, authorCell, licenseCell);
			list.append(row);
		};
		appendCredit('Nortantis', label('assetCreditsOriginal'), byId('upstreamLink').href, label('assetCreditsUnspecified'));
		for (const [name, author, url, license, licenseUrl] of assetCredits) {
			appendCredit(name, author, url, license, licenseUrl,
				license === 'CC-BY-4.0' ? label('assetCreditsAdapted') : '');
		}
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
			check.innerHTML = iconUse('check');
			button.append(copy, check);
			button.onclick = () => {
				setTextTypeValue(value, { notify: true });
				closeDropdown('textType', { restoreFocus: true });
			};
			button.onkeydown = (event) => handleDropdownOptionKeydown('textType', button, event);
			menu.append(button);
		});
		setTextTypeValue(state.labels.textTypes[current] ? current : 'Other_mountains');
	}

	function setSessionMetadata(metadata) {
		state.metadata = metadata || null;
		state.canUndo = Boolean(metadata?.canUndo);
		state.canRedo = Boolean(metadata?.canRedo);
		closeDropdown('textType');
		fillTextTypes();
		renderHistoryControls();
		renderViewControls();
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
		byId('loadingTitle').textContent = title;
		byId('loadingText').textContent = text || '';
		state.loadingProgress = 0;
		setLoadingProgress(progress);
		loading.hidden = false;
	}

	function hideLoading() {
		loading.hidden = true;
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
		const hasEditorSession = wasmSessionReady();
		byId('saveProject').disabled = !hasEditorSession || host.saving;
		const openGeneration = byId('openGeneration');
		openGeneration.disabled = !hasActiveProject || Boolean(host.loading);
		openGeneration.hidden = !hasActiveProject;
		document.querySelectorAll('[data-tool-button]').forEach((button) => {
			const tool = button.dataset.toolButton;
			const availableWithoutMap = ALWAYS_AVAILABLE_TOOLS.has(tool) || (tool === 'generation' && hasActiveProject);
			button.disabled = !hasEditorSession && !availableWithoutMap;
		});
		if (!hasActiveProject && !ALWAYS_AVAILABLE_TOOLS.has(state.activeTool)) setTool('projects');
		const exportButton = byId('exportProject');
		const exportBusy = state.exportPreparing || host.exporting;
		exportButton.disabled = !hasEditorSession || exportBusy;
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
			print.disabled = !(Number(project.size) > 0);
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

	function wasmLog(event, details = {}) {
		if (event.endsWith(':error') || event.endsWith(':unavailable')) console.error(`${WASM_LOG_PREFIX} ${event}`, details);
		else if (clientLoggingEnabled('WASM_LOGGING')) console.debug(`${WASM_LOG_PREFIX} ${event}`, details);
	}

	function base64ToBytes(base64) {
		const binary = atob(base64);
		const bytes = new Uint8Array(binary.length);
		for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
		return bytes;
	}

	function bytesToBase64(bytes) {
		let result = '';
		const chunkSize = 0x8000;
		for (let offset = 0; offset < bytes.length; offset += chunkSize) {
			result += String.fromCharCode(...bytes.subarray(offset, Math.min(bytes.length, offset + chunkSize)));
		}
		return btoa(result);
	}



	function initWasmRuntime() {
		if (wasmRuntime.ready) return wasmRuntime.ready;
		wasmRuntime.ready = new Promise((resolve, reject) => {
			const worker = new Worker(`${assetRoot}nortantis-wasm-worker.js`);
			wasmRuntime.worker = worker;
			worker.onmessage = (event) => {
				const message = event.data || {};
				const pending = wasmRuntime.requests.get(message.id);
				if (!pending) return;
				if (typeof message.phase === 'string') {
					pending.onProgress?.(message.phase);
					return;
				}
				wasmRuntime.requests.delete(message.id);
				if (message.ok) pending.resolve(message.result);
				else pending.reject(new Error(message.error || 'TeaVM Worker request failed'));
			};
			worker.onerror = (event) => {
				wasmRuntime.synced = false;
				wasmRuntime.sessionId = null;
				renderHostState();
				const error = new Error(event.message || 'TeaVM Worker failed');
				for (const pending of wasmRuntime.requests.values()) pending.reject(error);
				wasmRuntime.requests.clear();
				wasmLog('worker:error', { message: event.message });
			};
			const id = `wasm-${++wasmRuntime.requestCounter}`;
			wasmRuntime.requests.set(id, {
				resolve: (result) => {
					wasmRuntime.capabilities = result?.capabilities || null;
					fillGenerationArtPacks();
					wasmLog('runtime:ready', wasmRuntime.capabilities || {});
					resolve(wasmRuntime.capabilities);
				},
				reject
			});
			worker.postMessage({ id, op: 'init', payload: { logging: browserLogging } });
		}).catch((error) => {
			wasmRuntime.synced = false;
			wasmLog('runtime:unavailable', { error: String(error) });
			return null;
		});
		return wasmRuntime.ready;
	}

	async function wasmRequest(op, payload = {}, transfer = [], onProgress = undefined) {
		const capabilities = await initWasmRuntime();
		if (!capabilities || !wasmRuntime.worker) return null;
		return new Promise((resolve, reject) => {
			const id = `wasm-${++wasmRuntime.requestCounter}`;
			wasmRuntime.requests.set(id, { resolve, reject, onProgress });
			wasmRuntime.worker.postMessage({ id, op, payload: { sessionId: state.sessionId, ...payload } }, transfer);
		});
	}

	async function wasmOpenProject(projectId, projectBase64, projectResolution, workspaceRequestId, onProgress) {
        wasmRuntime.synced = false;
        renderHostState();
        const bytes = base64ToBytes(projectBase64);
        const result = await wasmRequest('openProject', {
            sessionId:projectId,
            projectBytes:bytes.buffer,
            projectResolution:Number.isFinite(projectResolution) && projectResolution > 0 ? projectResolution : null
        }, [bytes.buffer], onProgress);
        return applyWorkspaceFrame(result, projectId, workspaceRequestId);
    }

    async function applyWorkspaceFrame(result, projectId, workspaceRequestId) {
        if (state.sessionId !== projectId || state.workspaceRequestId !== workspaceRequestId) return false;
        if (!result?.handled) throw new Error('Wasm editor did not open the project');
        await applyWasmFrame(result, projectId, workspaceRequestId);
        if (state.sessionId !== projectId || state.workspaceRequestId !== workspaceRequestId) return false;
        wasmRuntime.sessionId = projectId;
        wasmRuntime.synced = true;
        renderHostState();
        return true;
    }

    async function initializeClientSession(sessionId, projectBase64, projectResolution, progressStart) {
        // The project sent to TeaVM may use a reduced render resolution. projectResolution remains canonical and is restored only when
        // serializing for save/export, so browser quality tuning never changes the stored .nort project.
        if (state.sessionId !== sessionId || !projectBase64) return false;
        const workspaceRequestId = state.workspaceRequestId;
        byId('loadingText').textContent = label('phaseStarting');
        setLoadingProgress(progressStart);
        wasmRuntime.openPromise = wasmOpenProject(
            sessionId, projectBase64, projectResolution, workspaceRequestId, (phase) => {
                if (state.workspaceRequestId === workspaceRequestId) displayMapPhase(phase, progressStart, 98);
            }
        );
        return await wasmRuntime.openPromise;
    }

    function wasmSessionReady() {
        return Boolean(state.sessionId && wasmRuntime.synced && wasmRuntime.sessionId === state.sessionId);
    }

    async function requireWasmSession(sessionId) {
        if (wasmRuntime.openPromise) await wasmRuntime.openPromise;
        if (!wasmRuntime.synced || wasmRuntime.sessionId !== sessionId || state.sessionId !== sessionId)
            throw new Error('Wasm editor is not ready for this project');
    }

    async function wasmCurrentProject(sessionId) {
        await requireWasmSession(sessionId);
        const result = await wasmRequest('currentProject', {sessionId});
        if (!result?.handled || !(result.projectBytes instanceof ArrayBuffer)) throw new Error('Wasm project serialization failed');
        return bytesToBase64(new Uint8Array(result.projectBytes));
    }

    async function applyWasmFrame(result, sessionId, workspaceRequestId = state.workspaceRequestId) {
        await previewPatchQueue;
        if (sessionId !== state.sessionId || workspaceRequestId !== state.workspaceRequestId) return;
        const previousLogging = state.metadata?.logging;
        if (result.metadata) setSessionMetadata({...result.metadata, logging:previousLogging});
        const width = Number(state.metadata?.previewWidth);
        const height = Number(state.metadata?.previewHeight);
        if (width > 0 && height > 0 && (map.width !== width || map.height !== height)) {
            map.width = width; map.height = height;
            mapSurface.style.width = `${width}px`; mapSurface.style.height = `${height}px`;
            overlay.setAttribute('width', String(width)); overlay.setAttribute('height', String(height));
            overlay.setAttribute('viewBox', `0 0 ${width} ${height}`);
            resizeOptimisticMap();
        }
        if (result.rgba instanceof ArrayBuffer && result.width > 0 && result.height > 0) {
            const pixels = new Uint8ClampedArray(result.rgba);
            if (pixels.length !== result.width * result.height * 4) throw new Error('Invalid Wasm frame dimensions');
            map.getContext('2d').putImageData(new ImageData(pixels, result.width, result.height), result.x, result.y);
        }
        if (Array.isArray(result.polygons)) {
            topologyRequestVersion += 1;
            state.topologyLoading = false;
            state.topology = buildTopology(result.polygons);
            state.topologySessionId = sessionId;
        } else if (Array.isArray(result.polygonUpdates) && topologyReady()) {
            updateTopology(result.polygonUpdates);
        }
        if (!state.hasFit) fit(); else applyTransform();
        if (state.cursorPoint && (Array.isArray(result.polygons) || result.polygonUpdates?.length))
            updateBrushFeedback(state.cursorPoint, false);
        renderOverlay();
    }

	async function postJson(url, body) {
        const localQueries = {
            '/api/editor/session/topology':'topology',
            '/api/editor/session/brush-selection':'brush-selection',
            '/api/editor/session/path-preview':'path-preview',
            '/api/editor/session/region-color':'region-color',
            '/api/editor/session/text-pick':'text-pick',
            '/api/editor/assets/icons':'icons'
        };
        if (localQueries[url]) {
            const sessionId = body.sessionId;
            await requireWasmSession(sessionId);
            const commandBytes = new TextEncoder().encode(JSON.stringify(body.command || {})).buffer;
            const result = await wasmRequest('query', {sessionId, operation:localQueries[url], commandBytes}, [commandBytes]);
            if (!result?.ok) throw new Error(result?.error || 'Wasm query failed');
            return result;
        }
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
		context.drawImage(map, (32 - width) / 2, (32 - height) / 2, width, height);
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
		hideLoading();
		state.sessionId = null;
		state.projectName = '';
		setSessionMetadata(null);
		resetTopology();
		clearOptimisticState();
		state.selectedText = null;
		state.selectedAsset = null;
		resetIconLibrary();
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
		invalidateBrushSelection();
		state.cursorPoint = null;
		topologyRequestVersion += 1;
		state.topology = null;
		state.topologySessionId = null;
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

	function normalizeTopologyPolygon(raw) {
		if (
			!Number.isInteger(Number(raw?.index)) ||
			!Array.isArray(raw?.points) ||
			raw.points.length < 3
		)
			return null;
		const points = raw.points
			.map((point) => [Number(point?.[0]), Number(point?.[1])])
			.filter((point) => Number.isFinite(point[0]) && Number.isFinite(point[1]));
		if (points.length < 3) return null;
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
		return {
			index: Number(raw.index),
			points,
			center,
			minX,
			minY,
			maxX,
			maxY,
			isWater: Boolean(raw.isWater),
			isLake: Boolean(raw.isLake),
			regionId: raw.regionId == null ? null : Number(raw.regionId),
			neighbors: Array.isArray(raw.neighbors)
				? raw.neighbors.map(Number).filter(Number.isInteger)
				: []
		};
	}

	function buildTopology(polygons) {
		const startedAt = performance.now();
		const normalized = [];
		const byId = new Map();
		for (const raw of polygons) {
			const polygon = normalizeTopologyPolygon(raw);
			if (!polygon) continue;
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

	function topologyReady() {
		return Boolean(state.topology && state.topologySessionId === state.sessionId);
	}

	function updateTopology(updates) {
		const topology = state.topology;
		const { grid, cellSize, keyFor } = topology;
		const visitBuckets = (polygon, visit) => {
			for (let x = Math.floor(polygon.minX / cellSize); x <= Math.floor(polygon.maxX / cellSize); x++)
				for (let y = Math.floor(polygon.minY / cellSize); y <= Math.floor(polygon.maxY / cellSize); y++)
					visit(keyFor(x, y));
		};
		for (const raw of updates) {
			const next = normalizeTopologyPolygon(raw);
			if (!next) continue;
			const previous = topology.byId.get(next.index);
			if (previous) {
				visitBuckets(previous, (key) => {
					const bucket = grid.get(key);
					if (!bucket) return;
					const index = bucket.indexOf(previous);
					if (index >= 0) bucket.splice(index, 1);
					if (!bucket.length) grid.delete(key);
				});
				Object.assign(previous, next);
			} else {
				topology.byId.set(next.index, next);
				topology.polygons.push(next);
			}
			const polygon = previous || next;
			visitBuckets(polygon, (key) => {
				const bucket = grid.get(key);
				if (bucket) bucket.push(polygon);
				else grid.set(key, [polygon]);
			});
		}
	}

	function optimisticContext() {
		return optimisticMap?.getContext('2d') || null;
	}

	function optimisticFill(mode) {
		if (mode === 'trees') return 'rgba(55, 126, 69, 0.58)';
		if (mode === 'erase') return 'rgba(166, 73, 60, 0.46)';
		return 'rgba(181, 132, 70, 0.62)';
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
		context.fillStyle = optimisticFill(mode);
		context.fill();
	}

	function redrawOptimisticMap() {
		const context = optimisticContext();
		if (!context) return;
		context.clearRect(0, 0, optimisticMap.width, optimisticMap.height);
		for (const [centerId, optimistic] of state.optimisticCells) {
			const polygon = optimistic.polygon || state.topology?.byId.get(centerId);
			if (polygon) drawOptimisticPolygon(polygon, optimistic.mode, context);
		}
	}

	function clearOptimisticState({ preserveIconGesture = false } = {}) {
		state.optimisticCells.clear();
		state.terrainGesture = null;
		if (!preserveIconGesture) state.iconGesture = null;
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

	function renderOverlay() {
		if (overlayRenderFrame) return;
		overlayRenderFrame = requestAnimationFrame(() => {
			overlayRenderFrame = 0;
			renderOverlayNow();
			if (brushFeedbackStartedAt !== null) {
				clientLog('GESTURE_BATCH_LOGGING', 'brush:feedback-frame', {
					inputToOverlayMs: Math.round(performance.now() - brushFeedbackStartedAt)
				});
				brushFeedbackStartedAt = null;
			}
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
		if (state.brushEdges.length) {
			state.brushEdges
				.filter((edge) => edge.internal)
				.forEach((edge) => appendOverlayPath(edge.points, 'brush-edge-internal'));
			state.brushEdges
				.filter((edge) => !edge.internal)
				.forEach((edge) => appendOverlayPath(edge.points, 'brush-edge-boundary'));
		} else {
			state.brushPolygons.forEach((polygon) => appendOverlayPolygon(polygon, 'brush-cell'));
		}
		const brush = brushFeedback();
		if (brush?.radius > 0 && state.cursorPoint) {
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
		if (state.activeTool === 'terrain')
			return { radius: state.terrainRadius / 2, selectionType: 'terrain.brush' };
		if (
			state.activeTool === 'provinces' &&
			(state.provinceMode === 'boundaryDraw' || state.provinceMode === 'boundaryErase')
		)
			return { radius: state.boundaryRadius };
		if (state.activeTool === 'lines') return { radius: state.lineRadius };
		if (state.activeTool === 'icons') {
			const mode = iconBrushKind();
			if (mode)
				return {
					radius: state.iconGesture?.radius ?? state.treeRadius / 2,
					selectionType: mode === 'erase' ? 'relief.erase' : 'trees.brush'
				};
			// Relief/city placement is a single click, so preview only its target cell.
			if (state.selectedAsset) return { radius: 0, selectionType: 'icon.center.set' };
		}
		return null;
	}

	function invalidateBrushSelection() {
		if (brushSelectionFrame) cancelAnimationFrame(brushSelectionFrame);
		brushSelectionFrame = 0;
		brushSelectionVersion += 1;
		brushSelectionContext = null;
		queuedBrushSelection = null;
		brushFeedbackStartedAt = null;
		state.brushPolygons = [];
		state.brushEdges = [];
	}

	function updateBrushFeedback(point, measureInput = true) {
		state.cursorPoint = point;
		const brush = brushFeedback();
		if (!brush?.selectionType || !state.sessionId) {
			invalidateBrushSelection();
			renderOverlay();
			return;
		}

		// All asset and terrain brushes use canonical connected centers and noisy edges.
		// Keep the last exact contour while the next selection is queued in the Worker.
		const type = brush.selectionType;
		const context = `${state.workspaceRequestId}:${type}:${brush.radius}:${state.iconMode}`;
		if (brushSelectionContext !== context) {
			invalidateBrushSelection();
			brushSelectionContext = context;
		}
		if (measureInput && brushFeedbackStartedAt === null) brushFeedbackStartedAt = performance.now();
		renderOverlay();
		queuedBrushSelection = { point, radius: brush.radius, type, version: brushSelectionVersion,
			sessionId: state.sessionId, workspaceRequestId: state.workspaceRequestId, context, requestedAt: performance.now() };
		scheduleBrushSelection();
	}

	function scheduleBrushSelection() {
		if (brushSelectionFrame || brushSelectionPending || !queuedBrushSelection) return;
		brushSelectionFrame = requestAnimationFrame(() => {
			brushSelectionFrame = 0;
			const request = queuedBrushSelection;
			queuedBrushSelection = null;
			if (request && isCurrentBrushSelection(request)) void requestBrushSelection(request);
		});
	}

	function isCurrentBrushSelection(request) {
		const brush = brushFeedback();
		return request.version === brushSelectionVersion && request.sessionId === state.sessionId &&
			request.workspaceRequestId === state.workspaceRequestId && state.cursorPoint !== null &&
			request.type === brush?.selectionType && request.radius === brush.radius &&
			request.context === `${state.workspaceRequestId}:${request.type}:${brush.radius}:${state.iconMode}` &&
			(state.activeTool === 'terrain' || state.activeTool === 'icons');
	}

	async function requestBrushSelection(request) {
		brushSelectionPending = true;
		try {
			const json = await postJson('/api/editor/session/brush-selection', {
				sessionId: request.sessionId,
				command: { type: request.type, x: request.point.x, y: request.point.y, radius: request.radius }
			});
			// New movement does not invalidate a completed exact contour. A tool/radius/workspace
			// change does; only one query is in flight, so responses cannot overtake one another.
			if (!isCurrentBrushSelection(request)) return;
			state.brushPolygons = Array.isArray(json.polygons) ? json.polygons : [];
			state.brushEdges = Array.isArray(json.edges) ? json.edges : [];
			clientLog('GESTURE_BATCH_LOGGING', 'brush:selection', {
				type: request.type,
				selectionMs: Math.round(performance.now() - request.requestedAt),
				polygonCount: state.brushPolygons.length
			});
			renderOverlay();
		} catch {
			// Keep the last valid contour until a newer request succeeds.
		} finally {
			brushSelectionPending = false;
			scheduleBrushSelection();
		}
	}

	function schedulePathPreview(points, type, radius) {
		state.pathPreviewPoints = [];
		state.pathPreviewPolygons = [];
		state.pathPreviewEdges = [];
		renderOverlay();
		window.clearTimeout(pathPreviewTimer);
		const version = ++pathPreviewVersion;
		if (!state.sessionId || points.length < 2) return;
		pathPreviewTimer = window.setTimeout(
			() => void requestPathPreview({ points, type, radius, version }),
			70
		);
	}

	async function requestPathPreview(request) {
		if (pathPreviewPending) {
			queuedPathPreview = request;
			return;
		}
		pathPreviewPending = true;
		try {
			try {
				const json = await postJson('/api/editor/session/path-preview', {
					sessionId: state.sessionId,
					command: { type: request.type, points: request.points, radius: request.radius }
				});
				if (request.version !== pathPreviewVersion) return;
				state.pathPreviewPoints = Array.isArray(json.points)
					? json.points.map(([x, y]) => ({ x, y }))
					: [];
				state.pathPreviewPolygons = Array.isArray(json.polygons) ? json.polygons : [];
				state.pathPreviewEdges = Array.isArray(json.edges) ? json.edges : [];
				renderOverlay();
			} catch {
				if (request.version !== pathPreviewVersion) return;
				state.pathPreviewPoints = [];
				state.pathPreviewPolygons = [];
				state.pathPreviewEdges = [];
				renderOverlay();
			}
		} finally {
			pathPreviewPending = false;
			if (queuedPathPreview) {
				const next = queuedPathPreview;
				queuedPathPreview = null;
				void requestPathPreview(next);
			}
		}
	}

	async function openProject(data) {
		if (!data?.projectId) return;
		const workspaceRequestId = ++state.workspaceRequestId;
		state.previewVersion += 1;
		window.clearTimeout(pathPreviewTimer);
		pathPreviewVersion += 1;
		queuedPathPreview = null;
		state.sessionId = data.projectId;
		state.projectName = data.name || label('editorTitle');
		state.projectResolution = null;
		state.hasFit = false;
		state.dirty = false;
		state.selectedText = null;
		resetIconLibrary();
		resetTopology();
		clearOptimisticState();
		state.historyGroup = null;
		clearOperationQueue();
		state.canUndo = false;
		state.canRedo = false;
		state.pathPreviewPoints = [];
		state.pathPreviewPolygons = [];
		state.pathPreviewEdges = [];
		wasmRuntime.synced = false;
		wasmRuntime.sessionId = null;
		wasmRuntime.openPromise = null;
		if (!(data.hasProjectData ?? Boolean(data.projectBase64))) {
			hideLoading();
			setSessionMetadata(null);
			map.width = 0;
			map.height = 0;
			optimisticMap.width = 0;
			optimisticMap.height = 0;
			mapSurface.removeAttribute('style');
			overlay.replaceChildren();
			emptyWorkspace.hidden = false;
			setTool('projects');
			renderHostState();
			return;
		}
		emptyWorkspace.hidden = true;
		renderHostState();
		const startedAt = performance.now();
		showLoading(label('loadingProject'), label('opening'), 8);
		let preparedAt = startedAt;
		let clientReady = false;
		try {
			try {
				const projectBytes = data.projectBase64
					? base64ToBytes(data.projectBase64).buffer
					: await readStoredProject(data.projectId);
				if (workspaceRequestId !== state.workspaceRequestId) return;
				preparedAt = performance.now();
				byId('loadingText').textContent = label('phaseStarting');
				wasmRuntime.openPromise = wasmRequest('openStoredProject', {
					sessionId: data.projectId,
					projectBytes,
					resolutionScale: browserResolutionScale
				}, [projectBytes], (phase) => {
					if (workspaceRequestId === state.workspaceRequestId) displayMapPhase(phase, 12, 98);
				}).then((result) => applyWorkspaceFrame(result, data.projectId, workspaceRequestId));
				clientReady = await wasmRuntime.openPromise;
			} catch {
				if (workspaceRequestId !== state.workspaceRequestId) return;
				showLoading(label('loadingProject'), label('opening'), 8);
				const response = await fetch('/api/editor/session/open-stream', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ sessionId: data.projectId, projectBase64: data.projectBase64 })
				});
				if (response.status === 403) {
					if (workspaceRequestId === state.workspaceRequestId) setStatus(label('fallbackSubscriptionRequired'));
					return;
				}
				if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
				let preparedProject;
				await readSse(response.body, (event, payload) => {
					if (workspaceRequestId !== state.workspaceRequestId || event === 'done') return false;
					if (event === 'result') preparedProject = JSON.parse(payload);
					if (event === 'error') throw new Error('projectOpenFailed');
					return true;
				});
				if (workspaceRequestId !== state.workspaceRequestId) return;
				if (!preparedProject?.projectBase64) throw new Error('Missing prepared project');
				preparedAt = performance.now();
				setSessionMetadata(preparedProject.metadata);
				clientReady = await initializeClientSession(
					data.projectId, preparedProject.projectBase64, Number(preparedProject.projectResolution) || null, 12
				);
			}
			if (!clientReady || workspaceRequestId !== state.workspaceRequestId) return;
			const readyAt = performance.now();
			clientLog('PATCH_PIPELINE_LOGGING', 'open:timing', {
				loadProjectMs: Math.round(preparedAt - startedAt),
				prepareWorkspaceMs: Math.round(readyAt - preparedAt),
				totalMs: Math.round(readyAt - startedAt)
			});
			setLoadingProgress(100);
			publishProjectThumbnail();
			setStatus(label('ready'));
		} catch {
			if (workspaceRequestId === state.workspaceRequestId) setStatus(label('genericError'));
		} finally {
			if (workspaceRequestId === state.workspaceRequestId) hideLoading();
		}
	}

	async function readStoredProject(projectId) {
		const response = await fetch(`/api/services/nortantis/projects/${encodeURIComponent(projectId)}/open?file=1`);
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		return response.arrayBuffer();
	}

	async function currentProject(currentOperationId, sessionId = state.sessionId) {
        if (!sessionId) throw new Error('Missing editor session');
        await whenEditorIdle();
        return await wasmCurrentProject(sessionId);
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

	function isTinyExportProject(projectBase64) {
		const settings = JSON.parse(new TextDecoder().decode(base64ToBytes(projectBase64)));
		const border = settings.drawBorder && settings.borderPosition === 'Outside map'
			? 2 * settings.borderWidth : 0;
		const side = (Math.max(settings.generatedWidth, settings.generatedHeight) + border)
			* settings.resolution;
		return Number.isFinite(side) && side > 0 && side <= 256.01;
	}

	function encodeWorkingMap(mimeType) {
		// Only the authoritative raster, not the DOM/SVG overlay or optimistic brush feedback.
		return new Promise((resolve) => map.toBlob(resolve, mimeType));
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
			const tiny = isTinyExportProject(projectBase64);
			const format = tiny ? 'png' : 'jpg';
			const mimeType = tiny ? 'image/png' : 'image/jpeg';
			const workingImage = tiny && map.width === 512 && map.height === 512
				? await encodeWorkingMap(mimeType) : null;
			const image = workingImage?.size > 0 && workingImage.type === mimeType
				? workingImage
				: await renderMapImage(() => base64ToBytes(projectBase64).buffer, mimeType);
			if (state.sessionId !== sessionId) throw new Error('Editor session changed');
			if (previewBase64)
				state.projectPreviewData[sessionId] = `data:image/jpeg;base64,${previewBase64}`;
			postParent('nortantis:export', {
				operationId: currentOperationId,
				projectId: sessionId,
				projectBase64,
				previewBase64,
				image,
				format
			});
		} catch {
			state.exportPreparing = false;
			state.exportHostStarted = false;
			renderHostState();
			if (state.sessionId === sessionId) setStatus(label('genericError'));
		}
	}

	async function renderMapImage(readBytes, mimeType, maxDimensionPixels = 0) {
		try {
			const projectBytes = await readBytes();
			const result = await wasmRequest('renderProject', { projectBytes, mimeType, maxDimensionPixels }, [projectBytes]);
			return result?.image instanceof Blob && result.image.size > 0 && result.image.type === mimeType
				? result.image
				: null;
		} catch {
			return null;
		}
	}

	async function requestProjectPrint(project) {
		const sessionId = project.id;
		const active = sessionId === state.sessionId;
		const currentOperationId = operationId('save');
		try {
			let projectBase64 = '';
			let previewBase64 = '';
			if (active) {
				projectBase64 = await currentProject(currentOperationId, sessionId);
				await previewPatchQueue;
				if (state.sessionId !== sessionId) return;
				previewBase64 = createProjectThumbnailBase64();
			}
			const image = await renderMapImage(
				() => active ? base64ToBytes(projectBase64).buffer : readStoredProject(sessionId),
				'image/png',
				3072
			);
			if (active && state.sessionId !== sessionId) return;
			postParent('nortantis:print', {
				operationId: currentOperationId,
				projectId: sessionId,
				name: project.name,
				projectBase64,
				previewBase64,
				image
			});
		} catch {
			if (state.sessionId === sessionId) setStatus(label('genericError'));
		}
	}

	function setTool(tool) {
		if (!state.sessionId && !ALWAYS_AVAILABLE_TOOLS.has(tool)) return;
		if (state.terrainGesture) cancelTerrainGesture();
		if (state.iconGesture) cancelIconGesture();
		for (const id of styledDropdownIds) closeDropdown(id);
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
		invalidateBrushSelection();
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
		if (state.editPending || state.operationQueue.length) return;
		const resolvers = state.operationIdleResolvers.splice(0);
		resolvers.forEach((resolve) => resolve());
	}

	function whenEditorIdle() {
		if (!state.editPending && !state.operationQueue.length) return Promise.resolve();
		return new Promise((resolve) => state.operationIdleResolvers.push(resolve));
	}

	function clearOperationQueue() {
		const queued = state.operationQueue.splice(0);
		queued.forEach((item) => {
			settleOptimisticCommit(item.optimisticCommit, false);
			item.resolve?.(null);
		});
		notifyEditorIdle();
		renderHistoryControls();
	}

	function renderHistoryControls() {
		const undo = byId('undoEdit');
		const redo = byId('redoEdit');
		if (!undo || !redo) return;
		const hasSession = wasmSessionReady();
		undo.disabled = !hasSession || !state.canUndo;
		redo.disabled = !hasSession || !state.canRedo;
		undo.setAttribute('aria-busy', String(state.editPending));
		redo.setAttribute('aria-busy', String(state.editPending));
	}

	function enqueueEditorOperation(
		kind,
		payload,
		{ coalesce = false, optimisticCommit = null } = {}
	) {
		if (!wasmSessionReady()) return Promise.resolve(null);
		const sessionId = state.sessionId;
		return new Promise((resolve) => {
			if (coalesce && kind === 'edit') {
				const previous = state.operationQueue.at(-1);
				if (
					previous?.kind === 'edit' &&
					previous.sessionId === sessionId &&
					previous.payload.type === payload.type &&
					previous.payload.historyGroup === payload.historyGroup
				) {
					if (['terrain.stroke', 'trees.stroke', 'relief.erase.stroke'].includes(payload.type)) {
						// Keep every sample while one frame is rendering; replacing a
						// queued stroke would leave holes in a fast drag.
						payload = { ...payload, points: [...previous.payload.points, ...payload.points] };
					}
					settleOptimisticCommit(previous.optimisticCommit, false);
					previous.resolve?.(null);
					state.operationQueue[state.operationQueue.length - 1] = {
						kind,
						payload,
						sessionId,
						resolve,
						coalesce,
						optimisticCommit,
						queuedAt: previous.queuedAt
					};
					return;
				}
			}
			state.operationQueue.push({ kind, payload, sessionId, resolve, coalesce, optimisticCommit, queuedAt: performance.now() });
			void processEditorOperations();
		});
	}

	async function processEditorOperations() {
        if (state.editPending) return;
        const item = state.operationQueue.shift();
        if (!item) { notifyEditorIdle(); renderHistoryControls(); return; }
        state.editPending = true;
        const startedAt = performance.now();
        renderHistoryControls();
        let result = null;
        let succeeded = false;
        try {
            await requireWasmSession(item.sessionId);
            if (item.kind === 'edit') {
                const commandBytes = new TextEncoder().encode(JSON.stringify(item.payload)).buffer;
                result = await wasmRequest('edit', {sessionId:item.sessionId, commandBytes}, [commandBytes]);
            } else result = await wasmRequest('history', {sessionId:item.sessionId, action:item.payload});
            if (!result?.handled) throw new Error('Wasm editor did not handle the operation');
            const receivedAt = performance.now();
            // A no-op has no pixels, topology or history change to apply.
            if (result.changed) await applyWasmFrame(result, item.sessionId);
            const appliedAt = performance.now();
            if (item.sessionId === state.sessionId && clientLoggingEnabled('PATCH_PIPELINE_LOGGING')) {
                const details = {type:item.payload?.type || item.kind, changed:result.changed,
                    queueMs:Math.round(startedAt-item.queuedAt), workerRoundTripMs:Math.round(receivedAt-startedAt),
                    applyMs:Math.round(appliedAt-receivedAt), patchWidth:result.width, patchHeight:result.height,
                    patchBytes:result.rgba?.byteLength || 0};
                clientLog('PATCH_PIPELINE_LOGGING', 'operation:timing', details);
                if (result.rgba && result.width > 0 && result.height > 0) {
                    const workspaceRequestId = state.workspaceRequestId;
                    requestAnimationFrame(() => {
                        if (workspaceRequestId === state.workspaceRequestId && item.sessionId === state.sessionId)
                            clientLog('PATCH_PIPELINE_LOGGING', 'operation:patch-frame', {
                                type:details.type, enqueueToPatchFrameMs:Math.round(performance.now()-item.queuedAt)
                            });
                    });
                }
            }
            if (item.sessionId === state.sessionId && result.rgba instanceof ArrayBuffer &&
                ['trees.stroke', 'relief.erase.stroke'].includes(item.payload?.type) &&
                clientLoggingEnabled('GESTURE_BATCH_LOGGING')) {
                const workspaceRequestId = state.workspaceRequestId;
                requestAnimationFrame(() => {
                    if (workspaceRequestId !== state.workspaceRequestId || item.sessionId !== state.sessionId) return;
                    clientLog('GESTURE_BATCH_LOGGING', 'icons:patch-frame', {
                        type: item.payload.type,
                        historyGroup: item.payload.historyGroup,
                        pointCount: item.payload.points.length,
                        queueMs: Math.round(startedAt - item.queuedAt),
                        workerRoundTripMs: Math.round(receivedAt - startedAt),
                        enqueueToPatchFrameMs: Math.round(performance.now() - item.queuedAt),
                        whileDrawing: state.iconGesture?.historyGroup === item.payload.historyGroup
                    });
                });
            }
            if (item.sessionId === state.sessionId && result.changed) {
                state.dirty = true;
                setStatus(label('unsaved'));
                if (item.kind !== 'edit') {
                    // A new icon stroke may already be queued behind this history operation.
                    clearOptimisticState({ preserveIconGesture: true });
                    state.selectedText = null; state.textDragPoint = null;
                    byId('deleteText').disabled = true; byId('textValue').value = '';
                    renderOverlay();
                }
            }
            succeeded = true;
            settleOptimisticCommit(item.optimisticCommit, true);
        } catch (error) {
            console.error('[nortantis-client] operation:error', {type:item.payload?.type || item.kind, error:String(error)});
            if (item.sessionId === state.sessionId) setStatus(label('genericError'));
        } finally {
            if (!succeeded && item.optimisticCommit) settleOptimisticCommit(item.optimisticCommit, false);
            item.resolve?.(result);
            state.editPending = false;
            renderHistoryControls();
            void processEditorOperations();
        }
    }

	function sendEdit(command, coalesce = false, options = {}) {
		const nextCommand =
			state.historyGroup && !command.historyGroup
				? { ...command, historyGroup: state.historyGroup }
				: command;
		return enqueueEditorOperation('edit', nextCommand, { coalesce, ...options });
	}

	function applyHistory(action) {
		if (action !== 'undo' && action !== 'redo') return Promise.resolve(null);
		if (state.iconGesture) cancelIconGesture();
		return enqueueEditorOperation('history', action);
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
		if (gesture.sampleCount >= MAX_TERRAIN_STROKE_POINTS) return;
		gesture.points.push([point.x, point.y]);
		gesture.sampleCount += 1;
		gesture.lastPoint = point;
	}

	function startTerrainGesture(point) {
		const token = nextOptimisticToken();
		const gesture = {
			token,
			mode: state.terrainMode,
			radius: state.terrainRadius / 2,
			points: [],
			sampleCount: 0,
			historyGroup: state.historyGroup,
			sessionId: state.sessionId,
			pending: null,
			lastPoint: null,
			startedAt: performance.now()
		};
		state.terrainGesture = gesture;
		addTerrainGestureSample(gesture, point);
		clientLog('GESTURE_BATCH_LOGGING', 'terrain:start', {
			token: gesture.token,
			mode: gesture.mode,
			radius: gesture.radius
		});
		flushTerrainGesture(gesture);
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
			MAX_TERRAIN_STROKE_POINTS - gesture.sampleCount
		);
		for (let step = 1; step <= steps; step += 1) {
			const ratio = step / steps;
			addTerrainGestureSample(gesture, {
				x: previous.x + (point.x - previous.x) * ratio,
				y: previous.y + (point.y - previous.y) * ratio
			});
		}
		flushTerrainGesture(gesture);
	}

	function flushTerrainGesture(gesture) {
		if (!gesture.points.length || gesture.sessionId !== state.sessionId) return;
		const points = gesture.points.splice(0);
		clientLog('GESTURE_BATCH_LOGGING', 'terrain:flush', {
			token: gesture.token,
			pointCount: points.length,
			gestureElapsedMs: Math.round(performance.now() - gesture.startedAt)
		});
		gesture.pending = sendEdit({
			type: 'terrain.stroke',
			historyGroup: gesture.historyGroup,
			mode: gesture.mode,
			radius: gesture.radius,
			points
		}, true);
	}

	function finishTerrainGesture() {
		const gesture = state.terrainGesture;
		state.terrainGesture = null;
		if (!gesture) return;
		flushTerrainGesture(gesture);
		return gesture.pending;
	}

	function cancelTerrainGesture() {
		const gesture = state.terrainGesture;
		state.terrainGesture = null;
		if (!gesture) return;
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
		if (gesture.sampleCount >= MAX_ICON_STROKE_POINTS) return;
		gesture.points.push([point.x, point.y]);
		gesture.sampleCount += 1;
		gesture.lastPoint = point;
	}

	function startIconGesture(point) {
		const mode = iconBrushKind();
		if (!mode) return;
		const gesture = {
			token: `icon-${Date.now()}-${++state.optimisticTokenCounter}`,
			mode,
			radius: state.treeRadius / 2,
			points: [],
			sampleCount: 0,
			historyGroup: state.historyGroup,
			sessionId: state.sessionId,
			workspaceRequestId: state.workspaceRequestId,
			pending: null,
			lastPoint: null,
			startedAt: performance.now(),
			asset: state.selectedAsset ? { ...state.selectedAsset } : null,
			density: state.treeDensity / 10
		};
		state.iconGesture = gesture;
		addIconGestureSample(gesture, point);
		clientLog('GESTURE_BATCH_LOGGING', 'icons:start', {
			token: gesture.token,
			historyGroup: gesture.historyGroup,
			mode,
			radius: gesture.radius
		});
		flushIconGesture(gesture);
	}

	function appendIconGesture(point) {
		const gesture = state.iconGesture;
		if (!gesture) return;
		const previous = gesture.lastPoint;
		if (!previous) {
			addIconGestureSample(gesture, point);
			flushIconGesture(gesture);
			return;
		}
		const distance = Math.hypot(point.x - previous.x, point.y - previous.y);
		const spacing = Math.max(3, gesture.radius * 0.42);
		if (distance < spacing) return;
		const steps = Math.min(
			Math.ceil(distance / spacing),
			MAX_ICON_STROKE_POINTS - gesture.sampleCount
		);
		for (let step = 1; step <= steps; step += 1) {
			const ratio = step / steps;
			addIconGestureSample(gesture, {
				x: previous.x + (point.x - previous.x) * ratio,
				y: previous.y + (point.y - previous.y) * ratio
			});
		}
		flushIconGesture(gesture);
	}

	function flushIconGesture(gesture) {
		if (!gesture.points.length || gesture.sessionId !== state.sessionId ||
			gesture.workspaceRequestId !== state.workspaceRequestId) return;
		const points = gesture.points.splice(0);
		const command = {
			type: gesture.mode === 'erase' ? 'relief.erase.stroke' : 'trees.stroke',
			historyGroup: gesture.historyGroup,
			radius: gesture.radius,
			points
		};
		if (gesture.mode === 'trees') {
			command.artPack = gesture.asset?.artPack;
			command.treeType = gesture.asset?.group;
			command.density = gesture.density;
		}
		clientLog('GESTURE_BATCH_LOGGING', 'icons:flush', {
			token: gesture.token,
			historyGroup: gesture.historyGroup,
			mode: gesture.mode,
			pointCount: points.length,
			sampleCount: gesture.sampleCount,
			gestureElapsedMs: Math.round(performance.now() - gesture.startedAt)
		});
		// Use real Nortantis patches during the drag, not a polygon fill. The shared
		// queue merges unsent samples while a patch renders and keeps one undo group.
		gesture.pending = sendEdit(command, true);
	}

	function finishIconGesture() {
		const gesture = state.iconGesture;
		state.iconGesture = null;
		if (!gesture) return;
		flushIconGesture(gesture);
		return gesture.pending;
	}

	function cancelIconGesture() {
		const gesture = state.iconGesture;
		state.iconGesture = null;
		if (!gesture) return;
		// Like terrain, already submitted samples remain committed on tool switches.
		state.drawing = false;
		if (state.historyGroup === gesture.historyGroup) state.historyGroup = null;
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
		});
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
		await sendEdit({ type: 'region.islands.lasso', points, color: state.regionColor });
	}

	async function regionAt(point) {
		if (state.provinceMode === 'pick') {
			try {
				const json = await postJson('/api/editor/session/region-color', {
					sessionId: state.sessionId,
					command: { x: point.x, y: point.y }
				});
				setRegionColor(json.color);
				byId('regionStatus').textContent = label('selectedRegion', { id: json.regionId });
			} catch {
				setStatus(label('genericError'));
			}
			return;
		}
		await sendEdit({ type: 'region.paint', x: point.x, y: point.y, color: state.regionColor });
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
		});
	}

	async function pickText(point) {
		try {
			const json = await postJson('/api/editor/session/text-pick', {
				sessionId: state.sessionId,
				command: { x: point.x, y: point.y }
			});
			state.selectedText = json.text;
			state.textDragPoint = null;
			if (json.text) {
				byId('textValue').value = json.text.text;
				setTextTypeValue(json.text.textType);
				byId('deleteText').disabled = false;
				renderOverlay();
				return;
			}
			byId('deleteText').disabled = true;
			beginInlineText(point);
		} catch {
			setStatus(label('genericError'));
		}
	}

	function beginInlineText(point, textType = null) {
		const client = projectToClient(point);
		inlineText.hidden = false;
		inlineText.value = '';
		inlineText.dataset.x = String(point.x);
		inlineText.dataset.y = String(point.y);
		if (textType) inlineText.dataset.textType = textType;
		else delete inlineText.dataset.textType;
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
		delete inlineText.dataset.textType;
	}

	async function commitInlineText() {
		if (inlineText.hidden) return;
		const value = inlineText.value.trim();
		const x = Number(inlineText.dataset.x);
		const y = Number(inlineText.dataset.y);
		const textType = inlineText.dataset.textType || byId('textType').value || 'Other_mountains';
		delete inlineText.dataset.textType;
		inlineText.hidden = true;
		if (!value) return;
		const json = await sendEdit({
			type: 'text.add',
			x,
			y,
			text: value,
			textType
		});
		if (json?.text) state.selectedText = json.text;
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
		await sendEdit({ type: 'text.delete', index: state.selectedText.index });
		state.selectedText = null;
		state.textDragPoint = null;
		byId('deleteText').disabled = true;
		byId('textValue').value = '';
		renderOverlay();
	}

	let iconPreviewObserver = null;
	let iconLibraryVersion = 0;
	function resetIconLibrary() {
		iconLibraryVersion++;
		iconPreviewObserver?.disconnect();
		state.iconAssets = null;
		state.selectedAsset = null;
		state.iconsLoading = false;
		byId('iconLibrary').replaceChildren();
	}

	async function loadIconAssets() {
		if (!state.sessionId || state.iconAssets || state.iconsLoading) return;
		const version = iconLibraryVersion;
		state.iconsLoading = true;
		byId('iconLibrary').textContent = label('opening');
		try {
			const assets = await postJson('/api/editor/assets/icons', { sessionId: state.sessionId });
			if (version !== iconLibraryVersion) return;
			state.iconAssets = assets;
			renderIconLibrary();
		} catch {
			if (version === iconLibraryVersion) byId('iconLibrary').textContent = label('genericError');
		} finally {
			if (version === iconLibraryVersion) state.iconsLoading = false;
		}
	}

	function renderIconLibrary() {
		const library = byId('iconLibrary');
		library.replaceChildren();
		iconPreviewObserver?.disconnect();
		iconPreviewObserver = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
			for (const entry of entries) {
				if (!entry.isIntersecting) continue;
				iconPreviewObserver?.unobserve(entry.target);
				void loadIconPreview(entry.target, JSON.parse(entry.target.dataset.asset));
			}
		}, { root: document.querySelector('.tool-panel-scroll'), rootMargin: '100px' }) : null;
		const allowed = ['mountains', 'hills', 'sand', 'trees', 'cities', 'magicLocations'];
		const catalog = state.iconAssets;
		// Legacy response still works; new runtimes return all bundled packs.
		const packs = catalog.packs || [{ artPack: catalog.artPack, types: catalog.types }];
		const categoryGroups = (pack, type) => {
			const actualType = type === 'magicLocations' ? 'cities' : type;
			const data = pack.types?.find(entry => entry.type === actualType);
			return (data?.groups || []).filter(group => group.icons.length && (actualType !== 'cities' || group.id.startsWith('magic-') === (type === 'magicLocations')));
		};
		// East borrows only missing roles/groups, without duplicating files or changing asset IDs.
		const easternFallbacks = {
			sand: { nortantis: ['dunes'] },
			trees: { 'do-sketch': ['acacia', 'cypress', 'cattails', 'dead'], 'do-symbols': ['cacti', 'palms'], 'do-fantasy-ink': ['mushrooms'] },
			magicLocations: { 'do-fantasy-ink': ['magic-crystals', 'magic-stone-circle', 'magic-cemetery'], 'do-symbols': ['magic-ruins', 'magic-volcano', 'magic-pyramid'] }
		};
		const activeFamily = fantasyFamilies.east.includes(catalog.artPack) ? 'east' : 'west';
		for (const family of Object.keys(fantasyFamilies)) {
			const style = document.createElement('details');
			style.className = 'icon-style';
			style.open = family === activeFamily;
			const styleHeading = document.createElement('summary');
			styleHeading.textContent = label(`fantasy-${family}`);
			style.append(styleHeading);
			const primary = packs.filter(pack => fantasyFamilies[family].includes(pack.artPack) || (family === 'west' && !fantasyFamilies.east.includes(pack.artPack)));
			for (const type of allowed) {
				const isMagic = type === 'magicLocations';
				const actualType = isMagic ? 'cities' : type;
				const entries = primary.map(pack => ({ pack, groups: categoryGroups(pack, type) })).filter(entry => entry.groups.length);
				if (family === 'east') {
					const existing = new Set(entries.flatMap(entry => entry.groups.map(group => group.id)));
					for (const pack of packs) {
						const permitted = easternFallbacks[type]?.[pack.artPack] || [];
						const groups = categoryGroups(pack, type).filter(group => permitted.includes(group.id) && !existing.has(group.id));
						if (groups.length) entries.push({ pack, groups });
						groups.forEach(group => existing.add(group.id));
					}
				}
				if (!entries.length) continue;
				const section = document.createElement('details');
				section.className = 'icon-category';
				section.open = family === activeFamily && type === 'trees';
				const heading = document.createElement('summary');
				heading.textContent = label(type);
				section.append(heading);
				const previews = [];
				for (const {pack, groups} of entries) {
					const groupHeading = document.createElement('div');
					groupHeading.className = 'icon-source-heading';
					groupHeading.textContent = label(`art-${pack.artPack}`) || pack.artPack;
					section.append(groupHeading);
					const grid = document.createElement('div');
					grid.className = 'icon-grid';
					const assets = groups.flatMap(group => (type === 'trees' ? group.icons.slice(0, 1) : group.icons)
						.map(name => ({ artPack: pack.artPack, type: actualType, group: group.id, name, magic: isMagic })));
					for (const asset of assets) {
						const button = document.createElement('button');
						button.type = 'button';
						button.className = 'icon-tile';
						const assetName = (isMagic ? label(asset.group) : (type === 'trees' ? label(`tree-${asset.group}`) || asset.group : asset.name)) || asset.name;
						button.setAttribute('aria-label', `${styleHeading.textContent}: ${label(type)}: ${assetName}`);
						button.dataset.tooltip = assetName;
						const image = document.createElement('img');
						image.alt = '';
						image.loading = 'lazy';
						image.dataset.asset = JSON.stringify(asset);
						button.append(image);
						button.onclick = () => {
							state.selectedAsset = { ...asset };
							library.querySelectorAll('.icon-tile').forEach(tile => tile.classList.toggle('active', tile === button));
							byId('treeDensityField').hidden = type !== 'trees';
							byId('treeRadiusField').hidden = state.iconMode !== 'erase' && type !== 'trees';
							if (state.cursorPoint) updateBrushFeedback(state.cursorPoint);
						};
						grid.append(button);
						if (iconPreviewObserver) iconPreviewObserver.observe(image);
						else previews.push([image, asset]);
					}
					section.append(grid);
				}
				style.append(section);
				if (previews.length) {
					const loadOpenPreviews = () => {
						if (style.open && section.open) previews.splice(0).forEach(([image, asset]) => void loadIconPreview(image, asset));
					};
					style.addEventListener('toggle', loadOpenPreviews);
					section.addEventListener('toggle', loadOpenPreviews);
				}
			}
			if (style.children.length > 1) library.append(style);
		}
		if (!library.children.length) library.textContent = label('emptyIcons');
	}

	async function loadIconPreview(image, asset) {
        try {
            const sessionId = state.sessionId;
            await requireWasmSession(sessionId);
            const result = await wasmRequest('iconPreview', {sessionId, ...asset});
            if (sessionId !== state.sessionId || !image.isConnected || !(result?.rgba instanceof ArrayBuffer)) return;
            const thumbnail = document.createElement('canvas');
            thumbnail.width = result.width; thumbnail.height = result.height;
            thumbnail.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(result.rgba), result.width, result.height), 0, 0);
            image.src = thumbnail.toDataURL('image/png');
        } catch { /* Placement data remains usable if a preview cannot be decoded. */ }
    }

	async function iconAt(point) {
		if (state.iconMode === 'erase')
			return sendEdit(
				{ type: 'relief.erase', x: point.x, y: point.y, radius: state.treeRadius / 2 },
				true
			);
		if (!state.selectedAsset) return Promise.resolve();
		const asset = state.selectedAsset;
		if (asset?.type === 'trees') {
			return sendEdit(
				{
					type: state.iconMode === 'place' ? 'trees.center.set' : 'trees.center.clear',
					x: point.x,
					y: point.y,
					radius: state.treeRadius / 2,
					artPack: asset.artPack,
					treeType: asset.group,
					density: state.treeDensity / 10
				},
				true
			);
		}
		const workspace = state.workspaceRequestId;
		const result = await sendEdit(
			{
				type: 'icon.center.set',
				x: point.x,
				y: point.y,
				iconKind: asset.type,
				artPack: asset.artPack,
				groupId: asset.group,
				iconName: asset.name
			},
			false
		);
		if (asset.magic && result?.handled && result.changed && workspace === state.workspaceRequestId && state.activeTool === 'icons' && state.selectedAsset === asset && inlineText.hidden) {
			// Use the normal city label style and text editor. Enter confirms, Esc skips.
			beginInlineText({ x: point.x, y: Math.max(0, point.y - 20) }, 'City');
			inlineText.placeholder = label('magicNamePlaceholder');
		}
		return result;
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

	function displayMapPhase(phase, start, end) {
		const phaseProgress = PHASE_PROGRESS[phase];
		if (typeof phaseProgress !== 'number') return;
		const progress = Math.round(start + ((end - start) * phaseProgress) / 100);
		if (progress < state.loadingProgress) return;
		byId('loadingText').textContent = phase === 'done'
			? label('loadingProject')
			: state.labels.phases[phase] || label('phaseStarting');
		setLoadingProgress(progress);
	}

	async function generateMap(blank) {
		const sessionId = state.sessionId;
		if (!sessionId) return;
		await whenEditorIdle();
		if (state.sessionId !== sessionId) return;
		const size = Number(byId('generationSize').value);
		const regionCountInput = byId('regionCount');
		if (!blank && !regionCountInput.reportValidity()) return;
		const workspaceRequestId = ++state.workspaceRequestId;
		const regionCount = blank ? null : Number(regionCountInput.value);
		const choice = generationChoices.get(generationFamily);
		if (!choice?.relief?.size || !choice?.city?.size) return;
		const reliefSelection = reliefPacks[generationFamily].filter(pack => choice.relief.has(pack));
		const citySelection = [...choice.city].sort();
		const artPack = reliefSelection[0];
		const [cityArtPack, , cityGroup] = citySelection[0].split('/');
		const selectedReliefPacks = reliefSelection.join(',');
		const selectedCityGroups = citySelection.join(',');
		const fantasyStyle = generationFamily;
		const vegetationBiomes = selectedVegetationBiomes(fantasyStyle);
		const forestDensityPercent = Number(byId('generationForestDensity').value);
		const selectedMagicTypesValue = selectedMagicTypes(fantasyStyle);
		const randomMagicBiomes = byId('generationMagicRandomBiomes').checked;
		const magicLocationCount = Number(byId('generationMagicCount').value);
		const magicLocationLabels = byId('generationMagicLabels').checked;
		const previousWorkspaceReady = wasmSessionReady();
		let workspaceReplaced = false;
		showLoading(label('generating'), label('phaseStarting'), 1);
		let previewReady = Promise.resolve();
		let browserProjectBase64 = null;
		try {
			wasmRuntime.synced = false;
			wasmRuntime.openPromise = null;
			try {
				const result = await wasmRequest('generateProject', {
					sessionId,
					title: state.projectName,
					size,
					blank,
					regionCount,
					artPack, vegetationBiomes, fantasyStyle, cityArtPack, cityGroup, selectedReliefPacks, selectedCityGroups, forestDensityPercent, selectedMagicTypes: selectedMagicTypesValue, randomMagicBiomes, magicLocationCount, magicLocationLabels,
					locale: state.locale || FALLBACK_LOCALE,
					resolutionScale: browserResolutionScale
				}, [], (phase) => {
					if (workspaceRequestId === state.workspaceRequestId) displayMapPhase(phase, 1, 98);
				});
				if (workspaceRequestId !== state.workspaceRequestId) return;
				if (!result?.handled) throw new Error('Wasm generation unavailable');
				workspaceReplaced = true;
				resetIconLibrary();
				state.historyGroup = null;
				clearOperationQueue();
				resetTopology();
				clearOptimisticState();
				state.hasFit = false;
				if (!(await applyWorkspaceFrame(result, sessionId, workspaceRequestId))) return;
				emptyWorkspace.hidden = true;
				state.dirty = true;
				byId('loadingText').textContent = label('save');
				await saveProject();
				if (workspaceRequestId === state.workspaceRequestId) setLoadingProgress(100);
				return;
			} catch {
				if (workspaceRequestId !== state.workspaceRequestId) return;
				showLoading(label('generating'), label('phaseStarting'), 1);
			}
			const response = await fetch('/api/editor/session/generate-stream', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					sessionId,
					name: state.projectName,
					size,
					blank,
					regionCount,
					artPack, vegetationBiomes, fantasyStyle, cityArtPack, cityGroup, selectedReliefPacks, selectedCityGroups, forestDensityPercent, selectedMagicTypes: selectedMagicTypesValue, randomMagicBiomes, magicLocationCount, magicLocationLabels,
					locale: state.locale || FALLBACK_LOCALE
				})
			});
			if (response.status === 403) {
				if (workspaceRequestId === state.workspaceRequestId) setStatus(label('fallbackSubscriptionRequired'));
				return;
			}
			if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
			await readSse(response.body, (event, data) => {
				if (workspaceRequestId !== state.workspaceRequestId) return false;
				if (event === 'phase') {
					const phase = JSON.parse(data);
					displayMapPhase(phase.key, 1, 60);
				}
				if (event === 'result') {
					const result = JSON.parse(data);
					workspaceReplaced = true;
					resetIconLibrary();
					emptyWorkspace.hidden = true;
					browserProjectBase64 = result.projectBase64 || null;
					state.projectResolution = Number(result.projectResolution) || null;
					setSessionMetadata(result.metadata);
					state.historyGroup = null;
					clearOperationQueue();
					resetTopology();
					clearOptimisticState();
					state.hasFit = false;
					previewReady = setPreview(result.previewBase64, true);
					state.dirty = true;
					setStatus(label('unsaved'));
				}
				if (event === 'done') {
					return false;
				}
				if (event === 'error') throw new Error('generationFailed');
				return true;
			});
			await previewReady;
			if (workspaceRequestId !== state.workspaceRequestId) return;
			const clientReady = await initializeClientSession(
				sessionId,
				browserProjectBase64,
				state.projectResolution,
				60
			);
			if (!clientReady || workspaceRequestId !== state.workspaceRequestId) return;
			byId('loadingText').textContent = label('save');
			await saveProject();
			if (workspaceRequestId === state.workspaceRequestId) setLoadingProgress(100);
		} catch {
			if (workspaceRequestId === state.workspaceRequestId) setStatus(label('genericError'));
		} finally {
			if (workspaceRequestId === state.workspaceRequestId) {
				if (!workspaceReplaced && previousWorkspaceReady && wasmRuntime.sessionId === sessionId) {
					wasmRuntime.synced = true;
					renderHostState();
				}
				hideLoading();
			}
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
	byId('generateMap').onclick = () => void generateMap(false);
	byId('generateBlank').onclick = () => void generateMap(true);
	byId('openGeneration').onclick = () => setTool('generation');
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
	for (const id of styledDropdownIds) {
		const trigger = byId(`${id}Trigger`);
		trigger.onclick = () => {
			if (dropdownIsOpen(id)) closeDropdown(id);
			else openDropdown(id, { focusSelected: true });
		};
		trigger.onkeydown = (event) => {
			if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
				event.preventDefault();
				openDropdown(id, { focusSelected: true });
			}
			if (event.key === 'Escape') closeDropdown(id);
			if (event.key === 'Tab') closeDropdown(id);
		};
	}
	document.addEventListener('pointerdown', (event) => {
		for (const id of styledDropdownIds) {
			const dropdown = byId(`${id}Dropdown`);
			const menu = byId(`${id}Menu`);
			if (!dropdown?.contains(event.target) && !menu?.contains(event.target)) closeDropdown(id);
		}

		const colorPicker = byId('regionColorPicker');
		if (regionColorPickerIsOpen() && !colorPicker?.contains(event.target)) closeRegionColorPicker();
	});
	function repositionOpenDropdowns() {
		for (const id of styledDropdownIds) {
			if (dropdownIsOpen(id)) positionDropdownMenu(id);
		}
	}
	document.querySelector('.tool-panel-scroll')?.addEventListener('scroll', repositionOpenDropdowns, {
		passive: true
	});
	window.addEventListener('resize', repositionOpenDropdowns);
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
		if (state.cursorPoint) updateBrushFeedback(state.cursorPoint);
	};
	byId('iconErase').onclick = () => {
		if (state.iconGesture) cancelIconGesture();
		state.iconMode = 'erase';
		byId('iconErase').classList.add('active');
		byId('iconPlace').classList.remove('active');
		byId('treeRadiusField').hidden = false;
		if (state.cursorPoint) updateBrushFeedback(state.cursorPoint);
	};
	byId('generationForestDensity').oninput = (event) => {
		byId('generationForestDensityValue').value = `${event.target.value}%`;
	};
	byId('generationMagicCount').oninput = (event) => {
		byId('generationMagicCountValue').value = `${event.target.value}`;
	};
	byId('generationMagicCountValue').value = `${byId('generationMagicCount').value}`;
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
		if (!wasmSessionReady()) return;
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
		if (state.activeTool === 'icons' && state.drawing && state.iconGesture) appendIconGesture(point);
	});

	async function finishPointer() {
		const releasedAt = performance.now();
		const workspaceRequestId = state.workspaceRequestId;
		const terrainFinish =
			state.activeTool === 'terrain' && state.drawing ? finishTerrainGesture() : null;
		const iconHistoryGroup = state.iconGesture?.historyGroup;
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
		if (terrainFinish) {
			const result = await terrainFinish;
			if (result?.handled && clientLoggingEnabled('GESTURE_BATCH_LOGGING')) requestAnimationFrame(() => {
				if (workspaceRequestId === state.workspaceRequestId)
					clientLog('GESTURE_BATCH_LOGGING', 'terrain:release-frame', {
						releaseToFrameMs: Math.round(performance.now() - releasedAt), changed: result.changed
					});
			});
		}
		if (iconFinish) {
			const result = await iconFinish;
			if (result?.handled && clientLoggingEnabled('GESTURE_BATCH_LOGGING')) requestAnimationFrame(() => {
				if (workspaceRequestId === state.workspaceRequestId)
					clientLog('GESTURE_BATCH_LOGGING', 'icons:release-frame', {
						historyGroup: iconHistoryGroup,
						releaseToFrameMs: Math.round(performance.now() - releasedAt), changed: result.changed
					});
			});
		}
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
		invalidateBrushSelection();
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
			if (commandKey && matchesPhysicalShortcut(event, 'KeyS', ['s', 'С‹'])) {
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
			if (
				editingText ||
				event.target instanceof HTMLSelectElement ||
				(event.target instanceof Element &&
					event.target.closest('.text-style-trigger, .text-style-menu, .generation-choice, .generation-biome, .generation-biome-settings summary, .icon-style summary, .asset-credits summary, .asset-credits a'))
			) return;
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
		if (event.data.type === 'nortantis:close') clearWorkspace();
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
				if (state.sessionId && !state.host.projects.some(project => project.id === state.sessionId)) clearWorkspace();
				else if (!state.host.projects.length) emptyWorkspace.hidden = false;
			});
		}
		if (event.data.type === 'nortantis:open' && state.allowNextProjectOpen) {
			state.allowNextProjectOpen = false;
			void openProject(event.data);
		}
	});

	applyTheme(readStoredTheme(), { persist: false });
	void initWasmRuntime();
	void applyLocale(FALLBACK_LOCALE).finally(() => postParent('nortantis:ready'));
})();
