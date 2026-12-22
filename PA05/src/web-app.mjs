import { readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultPublicDirectory = new URL('../public/', import.meta.url);
const defaultSourceDirectory = new URL('./', import.meta.url);
const securityHeaders = {
  // Map tiles come from OpenStreetMap, whose tile policy asks for a referrer:
  // the browser sends it the origin only, never a path.
  'content-security-policy': "default-src 'self'; img-src 'self' data: https://tile.openstreetmap.org; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
  'referrer-policy': 'strict-origin',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY'
};

const contentTypes = new Map(Object.entries({
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp'
}));
const navPattern = /<meta name="atp-nav" content="(\d+):([^"]+)">/;

// Every file in public/ is served at its own path, found once at start-up, so
// a new page or script needs no change here (docs/pa5-contracts.md, E4). A
// request can only name a file on this list.
function findAssets(publicDirectory, sourceDirectory) {
  const root = fileURLToPath(publicDirectory);
  const assets = new Map();
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const extension = entry.name.split('.').at(-1);
    if (!entry.isFile() || !contentTypes.has(extension)) continue;
    const file = join(entry.parentPath, entry.name);
    assets.set(`/${relative(root, file).split(sep).join('/')}`, {
      file,
      contentType: contentTypes.get(extension),
      cacheControl: extension === 'html' ? 'no-cache' : 'public, max-age=300'
    });
  }
  assets.set('/', assets.get('/index.html'));
  // The browser shares the server's Vietnam time code.
  assets.set('/src/vn-time.mjs', { file: fileURLToPath(new URL('vn-time.mjs', sourceDirectory)), contentType: contentTypes.get('mjs'), cacheControl: 'public, max-age=300' });
  return assets;
}

// The pages that ask for a place in the menu, in their own order.
function findNav(assets) {
  return [...assets].filter(([path]) => path.endsWith('.html')).flatMap(([href, { file }]) => {
    const [, order, label] = navPattern.exec(readFileSync(file, 'utf8')) ?? [];
    return label ? [{ href, label, order: Number(order) }] : [];
  }).sort((first, second) => first.order - second.order).map(({ href, label }) => ({ href, label }));
}

function json(status, body) {
  return { status, headers: { ...securityHeaders, 'content-type': 'application/json' }, body };
}

export function createWebApp({ api, publicDirectory = defaultPublicDirectory, sourceDirectory = defaultSourceDirectory }) {
  if (!api || typeof api.handle !== 'function') throw new TypeError('An API handler is required.');
  const assets = findAssets(publicDirectory, sourceDirectory);
  const nav = findNav(assets);
  return {
    async handle(request) {
      if (request.method === 'GET' && request.path === '/healthz') return json(200, { status: 'ok' });
      if (request.method === 'GET' && request.path === '/nav.json') return json(200, { pages: nav });
      const asset = request.method === 'GET' ? assets.get(request.path) : null;
      if (asset) {
        const body = await readFile(asset.file);
        return {
          status: 200,
          headers: {
            ...securityHeaders,
            'cache-control': asset.cacheControl,
            'content-type': asset.contentType
          },
          body
        };
      }
      const result = await api.handle(request);
      return { ...result, headers: { ...securityHeaders, ...result.headers } };
    }
  };
}
