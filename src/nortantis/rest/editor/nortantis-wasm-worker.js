'use strict';

const LOG_PREFIX = '[nortantis-teavm-worker]';
const RUNTIME_URL = '/editor/wasm/nortantis-editor.wasm-runtime.js';
const WASM_URL = '/editor/wasm/nortantis-editor.wasm';

let runtimePromise;
let capabilities = null;

function log(event, details = {}) {
	console.debug(`${LOG_PREFIX} ${event}`, details);
}

function errorText(error) {
	if (error instanceof Error) return error.stack || error.message;
	return String(error);
}

async function runtime() {
	if (!runtimePromise) {
		runtimePromise = (async () => {
			const startedAt = performance.now();
			log('runtime:load:start', { runtimeUrl: RUNTIME_URL, wasmUrl: WASM_URL });
			importScripts(RUNTIME_URL);
			if (!globalThis.TeaVM?.wasmGC?.load) {
				throw new Error('TeaVM Wasm GC runtime loader was not registered');
			}
			const instance = await globalThis.TeaVM.wasmGC.load(WASM_URL);
			if (typeof instance.exports.main === 'function') instance.exports.main([]);
			capabilities = JSON.parse(instance.exports.probe());
			log('runtime:load:success', {
				durationMs: Math.round(performance.now() - startedAt),
				capabilities
			});
			return instance;
		})().catch((error) => {
			log('runtime:load:error', { error: errorText(error) });
			throw error;
		});
	}
	return runtimePromise;
}

function transferableCopy(bytes) {
	if (bytes == null) return new ArrayBuffer(0);
	if (bytes instanceof ArrayBuffer) return bytes.slice(0);
	if (ArrayBuffer.isView(bytes)) {
		return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength).slice().buffer;
	}
	throw new Error(`Unexpected TeaVM byte array value: ${Object.prototype.toString.call(bytes)}`);
}

async function handle(op, payload) {
	const teavm = await runtime();
	if (op === 'init') return { capabilities };
	if (op === 'openProject') {
		const bytes = new Uint8Array(payload.projectBytes);
		teavm.exports.openProject(bytes);
		return { handled: true, projectBytes: bytes.byteLength };
	}
	if (op === 'currentProject') {
		const buffer = transferableCopy(teavm.exports.currentProject());
		return { handled: true, projectBytes: buffer };
	}
	if (op === 'edit') {
		// Transport is already Worker-local. Image/Painter migration will turn this capability on;
		// until then editor.js explicitly falls through to JavaRESTSERVER.
		if (!capabilities?.edit || !capabilities?.render) {
			return { handled: false, fallback: 'browser-image-backend-not-ready' };
		}
		return { handled: false, fallback: 'edit-export-not-wired' };
	}
	if (op === 'generate') {
		if (!capabilities?.generate) {
			return { handled: false, fallback: 'java-generation-export-not-migrated' };
		}
		if (!capabilities?.render) {
			return { handled: false, fallback: 'browser-image-backend-not-ready' };
		}
		return { handled: false, fallback: 'generate-render-export-not-wired' };
	}
	throw new Error(`Unknown Wasm worker operation: ${op}`);
}

self.onmessage = async (event) => {
	const { id, op, payload = {} } = event.data || {};
	if (!id || !op) return;
	const startedAt = performance.now();
	try {
		const result = await handle(op, payload);
		const response = { id, ok: true, result };
		const transfer = [];
		if (result?.projectBytes instanceof ArrayBuffer) transfer.push(result.projectBytes);
		self.postMessage(response, transfer);
		log('request:success', { op, handled: result?.handled, durationMs: Math.round(performance.now() - startedAt) });
	} catch (error) {
		const message = errorText(error);
		self.postMessage({ id, ok: false, error: message });
		log('request:error', { op, durationMs: Math.round(performance.now() - startedAt), error: message });
	}
};

void runtime();
