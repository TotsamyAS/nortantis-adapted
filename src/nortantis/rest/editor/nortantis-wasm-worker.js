'use strict';

const LOG_PREFIX = '[nortantis-teavm-worker]';
const assetRoot = new URL('.', self.location.href).pathname;
const RUNTIME_URL = `${assetRoot}wasm/nortantis-editor.wasm-runtime.js`;
const WASM_URL = `${assetRoot}wasm/nortantis-editor.wasm`;
let runtimePromise;
let resourcesPromise;
let capabilities;
let sessionId = null;
const operationQueue = [];
const previewQueue = [];
let processing = false;
let logging = {};

function log(event, details = {}) {
    if (event.endsWith(':error')) console.error(`${LOG_PREFIX} ${event}`, details);
    else if (logging.WASM_LOGGING) console.debug(`${LOG_PREFIX} ${event}`, details);
}
function errorText(error) {
    if (!(error instanceof Error)) return String(error);
    // TeaVM exposes the Java message through a getter; Firefox's native stack can omit it.
    const message = `${error.name}: ${error.message}`;
    return error.stack ? `${message}\n${error.stack}` : message;
}
async function runtime() {
    if (!runtimePromise) runtimePromise = (async () => {
        if (typeof OffscreenCanvas !== 'function') throw new Error('OffscreenCanvas is required');
        importScripts(RUNTIME_URL);
        const instance = await TeaVM.wasmGC.load(WASM_URL, {stackDeobfuscator: {enabled: true}});
        instance.exports.main([]);
        instance.exports.configureLogging(Boolean(logging.PATCH_PIPELINE_LOGGING), Boolean(logging.ENGINE_LOGGING));
        capabilities = JSON.parse(instance.exports.probe());
        log('runtime:ready', capabilities);
        return instance;
    })();
    return runtimePromise;
}
async function resources(java) {
    if (!resourcesPromise) resourcesPromise = (async () => {
        const response = await fetch(`${assetRoot}assets/manifest.txt`);
        if (!response.ok) throw new Error(`Asset manifest: HTTP ${response.status}`);
        const manifest = await response.text();
        java.installResource('assets/manifest.txt', new TextEncoder().encode(manifest));
        const paths = manifest.split(/\r?\n/).map(line => line.split('\t')).filter(parts => parts[1] === 'F').map(parts => parts[0]);
        let next = 0;
        // Bounded downloads at project initialization; editing only reads the installed assets.
        await Promise.all(Array.from({length: Math.min(6, paths.length)}, async () => {
            while (next < paths.length) {
                const path = paths[next++];
                if (!path.startsWith('assets/') || path.split('/').some(part => part === '..' || part === '.') || path.includes('\\'))
                    throw new Error('Invalid asset path');
                const asset = await fetch(assetRoot + path.split('/').map(encodeURIComponent).join('/'));
                if (!asset.ok) throw new Error(`Asset ${path}: HTTP ${asset.status}`);
                java.installResource(path, new Uint8Array(await asset.arrayBuffer()));
            }
        }));
        java.initializeResources();
        capabilities.artPacks = JSON.parse(java.editorArtPacks());
        log('assets:ready', {count: paths.length, artPacks: capabilities.artPacks});
    })().catch(error => { resourcesPromise = null; throw error; });
    return resourcesPromise;
}
function transferableCopy(bytes) {
    if (bytes instanceof ArrayBuffer) return bytes.slice(0);
    if (ArrayBuffer.isView(bytes)) return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength).slice().buffer;
    throw new Error('Unexpected Wasm byte buffer');
}
async function handle(op, payload, reportProgress) {
    if (op === 'init') logging = payload.logging || {};
    const {exports: java} = await runtime();
    if (op === 'init') {
        // Initialization starts when the editor mounts so projects can reuse the loaded resources.
        await resources(java);
        return {capabilities};
    }
    if (op === 'openProject' || op === 'openStoredProject') {
        sessionId = null;
        await resources(java);
        const projectBytes = new Uint8Array(payload.projectBytes);
        const result = op === 'openStoredProject'
            ? await java.openStoredProject(projectBytes, payload.resolutionScale, reportProgress)
            : await java.openProject(projectBytes, payload.projectResolution || 0, reportProgress);
        sessionId = payload.sessionId;
        return result;
    }
    if (op === 'generateProject') {
        await resources(java);
        const {size, blank, regionCount, locale, title, resolutionScale, artPack, vegetationBiomes, fantasyStyle, cityArtPack, cityGroup, selectedReliefPacks, selectedCityGroups, forestDensityPercent, selectedMagicTypes, randomMagicBiomes, magicLocationCount, magicLocationLabels} = payload;
        const result = await java.generateProject(size, blank, regionCount || 0, locale, title, resolutionScale, artPack || "nortantis", vegetationBiomes ?? "all", fantasyStyle ?? "", cityArtPack ?? "", cityGroup ?? "", selectedReliefPacks ?? "", selectedCityGroups ?? "", forestDensityPercent ?? 100, selectedMagicTypes ?? "", randomMagicBiomes ?? false, magicLocationCount ?? 4, magicLocationLabels !== false, reportProgress);
        sessionId = payload.sessionId;
        return result;
    }
    if (op === 'renderProject') {
        await resources(java);
        const {projectBytes, mimeType, maxDimensionPixels} = payload;
        const image = await java.renderProject(new Uint8Array(projectBytes), mimeType, maxDimensionPixels);
        return {image};
    }
    if (!sessionId || payload.sessionId !== sessionId) throw new Error('Editor session changed');
    if (op === 'currentProject') return {handled:true, projectBytes:transferableCopy(await java.currentProject())};
    if (op === 'edit') return await java.edit(new Uint8Array(payload.commandBytes));
    if (op === 'history') return await java.history(payload.action);
    if (op === 'query') return await java.query(payload.operation, new Uint8Array(payload.commandBytes || new ArrayBuffer(0)));
    if (op === 'iconPreview') return await java.iconPreview(payload.type, payload.group, payload.name, payload.artPack || '');
    throw new Error(`Unknown Wasm worker operation: ${op}`);
}
self.onmessage = event => {
    const {id, op, payload = {}} = event.data || {};
    if (!id || !op) return;
    (op === 'iconPreview' ? previewQueue : operationQueue).push({id, op, payload, queuedAt:performance.now()});
    void processQueue();
};

async function processQueue() {
    if (processing) return;
    processing = true;
    // Async decoding yields. Never enter Java concurrently; thumbnails yield to editor operations.
    while (operationQueue.length || previewQueue.length) {
        const {id, op, payload, queuedAt} = operationQueue.shift() || previewQueue.shift();
        const startedAt = performance.now();
        try {
            const result = await handle(op, payload, phase => self.postMessage({id, phase}));
            const transferStartedAt = performance.now();
            const transfer = [];
            if (result.rgba && ArrayBuffer.isView(result.rgba)) {
                // WasmImage.rgba returns fresh getImageData storage, never Wasm memory.
                const pixels = result.rgba;
                result.rgba = pixels.byteOffset === 0 && pixels.byteLength === pixels.buffer.byteLength
                    ? pixels.buffer : transferableCopy(pixels);
                transfer.push(result.rgba);
            }
            if (result.projectBytes instanceof ArrayBuffer) transfer.push(result.projectBytes);
            self.postMessage({id, ok:true, result}, transfer);
            if (logging.WASM_LOGGING) log('request:success', {op, durationMs:Math.round(performance.now()-startedAt),
                queueMs:Math.round(startedAt-queuedAt),
                ...(op === 'edit' ? {changed:result.changed, width:result.width, height:result.height,
                    transferPostMs:Math.round(performance.now()-transferStartedAt),
                    polygonCount:result.polygons?.length || 0, polygonUpdates:result.polygonUpdates?.length || 0} : {})});
        } catch (error) {
            self.postMessage({id, ok:false, error:errorText(error)});
            log('request:error', {op, error:errorText(error)});
        }
        // Receive newly posted edits before choosing the next thumbnail.
        await new Promise(resolve => setTimeout(resolve, 0));
    }
    processing = false;
}
