import { readdir } from 'node:fs/promises';
import { extname, join, normalize, relative, resolve } from 'node:path';

const port = Number(process.env.NORTANTIS_REST_PORT || 8091);
const runtimeBuild = 'do-na-13';
const editorRoot = resolve(process.env.NORTANTIS_EDITOR_ROOT || '/app/editor');
const assetsRoot = resolve(process.env.NORTANTIS_ASSETS_ROOT || '/app/assets');
const configPath = resolve(process.env.NORTANTIS_CONFIG_PATH || '/app/config.json');
const installedArtRoot = join(assetsRoot, 'installed art pack');
const booksRoot = join(assetsRoot, 'books');
const allowedIconTypes = new Set(['mountains', 'sand', 'trees', 'cities']);
const allowedExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const generationResourceCache = new Map();
const mimeTypes = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.js', 'text/javascript; charset=utf-8'], ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'], ['.properties', 'text/plain; charset=utf-8'], ['.txt', 'text/plain; charset=utf-8'],
  ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.webp', 'image/webp'], ['.svg', 'image/svg+xml']
]);

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

function safePath(root, requested) {
  const target = resolve(root, requested.replace(/^[/\\]+/, ''));
  const rel = relative(root, target);
  if (rel.startsWith('..') || rel.includes(`..${process.platform === 'win32' ? '\\' : '/'}`)) return null;
  return target;
}

async function staticFile(root, requested, fallbackIndex = false) {
  let target = safePath(root, requested || '');
  if (!target) return new Response('Forbidden', { status: 403 });
  if (fallbackIndex && (!requested || requested === '/')) target = join(root, 'index.html');
  const file = Bun.file(target);
  if (!(await file.exists())) return new Response('Not found', { status: 404 });
  const extension = extname(target).toLowerCase();
  const executableEditorAsset = extension === '.html' || extension === '.js' || extension === '.css' || extension === '.json';
  return new Response(file, { headers: {
    'content-type': mimeTypes.get(extension) || 'application/octet-stream',
    // Editor JS is intentionally revalidated on every load. Keeping a one-hour max-age here
    // made a freshly rebuilt container execute the previous renderer bundle in the browser.
    'cache-control': executableEditorAsset ? 'no-store, max-age=0' : 'public, max-age=86400'
  } });
}

function iconBaseName(filename) {
  let base = filename.slice(0, filename.length - extname(filename).length);
  base = base.replace(/(?:\s|_)(?:width=|w)\d+/gi, '').replace(/(?:\s|_)(?:height=|h)\d+/gi, '').replace(/(?:\s|_)(?:alpha=|a)\d+/gi, '').trim();
  return base;
}

async function iconGroups(type) {
  const typeRoot = join(installedArtRoot, type);
  let entries = [];
  try { entries = await readdir(typeRoot, { withFileTypes: true }); } catch { return []; }
  const groups = [];
  for (const entry of entries.filter(entry => entry.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    let files = [];
    try { files = await readdir(join(typeRoot, entry.name), { withFileTypes: true }); } catch { continue; }
    const icons = files.filter(file => file.isFile() && allowedExtensions.has(extname(file.name).toLowerCase()))
      .map(file => iconBaseName(file.name)).filter(Boolean).sort().slice(0, 120);
    if (icons.length) groups.push({ id: entry.name, icons });
  }
  return groups;
}


async function runtimeConfig() {
  const startedAt = performance.now();
  try {
    const file = Bun.file(configPath);
    const parsed = await file.json();
    return json({ ok: true, runtimeBuild, logging: parsed?.logging && typeof parsed.logging === 'object' ? parsed.logging : {}, durationMs: Math.round((performance.now() - startedAt) * 10) / 10 });
  } catch (error) {
    return json({ ok: false, runtimeBuild, logging: {}, error: String(error), durationMs: Math.round((performance.now() - startedAt) * 10) / 10 }, 500);
  }
}

function normalizeLocale(value) {
  const locale = String(value || 'ru').trim().toLowerCase().split(/[-_]/, 1)[0];
  return locale === 'ru' ? 'ru' : 'en';
}

async function readNameList(path) {
  try {
    const text = await Bun.file(path).text();
    return text.split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
  } catch { return []; }
}

async function generationNamePack(localeInput, requestedBooks) {
  const locale = normalizeLocale(localeInput);
  if (locale === 'ru') {
    const [placeNames, personNames, regionNames, regionDisallowedSuffixes] = await Promise.all([
      readNameList(join(booksRoot, 'ru_fantasy_place_names.txt')),
      readNameList(join(booksRoot, 'ru_fantasy_person_names.txt')),
      readNameList(join(booksRoot, 'ru_fantasy_region_names.txt')),
      readNameList(join(booksRoot, 'ru_fantasy_region_disallowed_suffixes.txt'))
    ]);
    return { locale, placeNames, personNames, regionNames, regionDisallowedSuffixes };
  }
  let bookNames = Array.isArray(requestedBooks) ? requestedBooks.map(String).filter(Boolean) : [];
  if (!bookNames.length) {
    let entries = [];
    try { entries = await readdir(booksRoot, { withFileTypes: true }); } catch { entries = []; }
    bookNames = entries.filter(entry => entry.isFile() && entry.name.endsWith('_place_names.txt') && !entry.name.startsWith('ru_'))
      .map(entry => entry.name.slice(0, -'_place_names.txt'.length)).sort().slice(0, 6);
  }
  const placeNames = [];
  const personNames = [];
  for (const book of bookNames.slice(0, 12)) {
    if (book.includes('..') || /[/\\]/.test(book)) continue;
    placeNames.push(...await readNameList(join(booksRoot, `${book}_place_names.txt`)));
    personNames.push(...await readNameList(join(booksRoot, `${book}_person_names.txt`)));
  }
  return { locale, placeNames: placeNames.slice(0, 5000), personNames: personNames.slice(0, 5000), regionNames: [], regionDisallowedSuffixes: [] };
}

async function iconFileBase64(path) {
  const bytes = new Uint8Array(await Bun.file(path).arrayBuffer());
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
}

async function generationIconAssets(type, limit) {
  const groups = await iconGroups(type);
  const result = [];
  for (const group of groups) {
    const perGroup = type === 'trees' ? 1 : 3;
    for (const name of group.icons.slice(0, perGroup)) {
      const path = await findIcon(type, group.id, name);
      if (!path) continue;
      result.push({ type, group: group.id, name, imageBase64: await iconFileBase64(path) });
      if (result.length >= limit) return result;
    }
  }
  return result;
}

async function generationResources(request) {
  const startedAt = performance.now();
  let input = {};
  try { input = await request.json(); } catch {}
  const locale = normalizeLocale(input?.locale);
  const books = Array.isArray(input?.books) ? input.books.map(String).filter(Boolean).sort() : [];
  const cacheKey = `${locale}:${books.join('|')}`;
  let value = generationResourceCache.get(cacheKey);
  if (!value) {
    const [mountains, trees, cities, sand, names] = await Promise.all([
      generationIconAssets('mountains', 18), generationIconAssets('trees', 10), generationIconAssets('cities', 16), generationIconAssets('sand', 6),
      generationNamePack(locale, books)
    ]);
    value = { ok: true, artPack: 'nortantis', icons: { mountains, trees, cities, sand }, names };
    generationResourceCache.set(cacheKey, value);
  }
  return json({ ...value, durationMs: Math.round((performance.now() - startedAt) * 10) / 10 });
}

async function iconAssets() {
  const types = [];
  for (const type of allowedIconTypes) types.push({ type, groups: await iconGroups(type) });
  return json({ ok: true, artPack: 'nortantis', types });
}

async function findIcon(type, group, name) {
  if (!allowedIconTypes.has(type) || !group || !name || group.includes('..') || /[/\\]/.test(group)) return null;
  const folder = safePath(join(installedArtRoot, type), group);
  if (!folder) return null;
  let files = [];
  try { files = await readdir(folder, { withFileTypes: true }); } catch { return null; }
  const match = files.find(file => file.isFile() && allowedExtensions.has(extname(file.name).toLowerCase()) && iconBaseName(file.name) === name);
  return match ? join(folder, match.name) : null;
}

async function iconPreview(request) {
  let input;
  try { input = await request.json(); } catch { return json({ ok: false, error: 'invalidJson' }, 400); }
  const path = await findIcon(String(input?.type || ''), String(input?.group || ''), String(input?.name || ''));
  if (!path) return json({ ok: false, error: 'notFound' }, 404);
  const file = Bun.file(path);
  const extension = extname(path).toLowerCase();
  return new Response(file, { headers: { 'content-type': mimeTypes.get(extension) || 'application/octet-stream', 'cache-control': 'public, max-age=86400' } });
}

const server = Bun.serve({
  hostname: '0.0.0.0',
  port,
  async fetch(request) {
    const url = new URL(request.url);
    const path = decodeURIComponent(url.pathname);
    if (path === '/health') return json({ ok: true, runtime: 'bun', java: false, runtimeBuild });
    if (path === '/editor/api/config' && request.method === 'GET') return runtimeConfig();
    if (path === '/editor/api/assets/icons' && request.method === 'POST') return iconAssets();
    if (path === '/editor/api/assets/generation-resources' && request.method === 'POST') return generationResources(request);
    if (path === '/editor/api/assets/icon-preview' && request.method === 'POST') return iconPreview(request);
    if (path === '/editor' || path === '/editor/') return staticFile(editorRoot, 'index.html');
    if (path.startsWith('/editor/')) return staticFile(editorRoot, path.slice('/editor/'.length));
    return new Response('Not found', { status: 404 });
  }
});

console.log(`Nortantis TypeScript editor runtime listening on ${server.hostname}:${server.port}`);
