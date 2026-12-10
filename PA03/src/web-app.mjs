import { readFile } from 'node:fs/promises';

const defaultPublicDirectory = new URL('../public/', import.meta.url);
const defaultSourceDirectory = new URL('./', import.meta.url);
const securityHeaders = {
  'content-security-policy': "default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY'
};

const assets = new Map([
  ['/', { file: 'index.html', contentType: 'text/html; charset=utf-8', cacheControl: 'no-cache' }],
  ['/index.html', { file: 'index.html', contentType: 'text/html; charset=utf-8', cacheControl: 'no-cache' }],
  ['/app.js', { file: 'app.js', contentType: 'text/javascript; charset=utf-8', cacheControl: 'public, max-age=300' }],
  ['/schedule-form.mjs', { file: 'schedule-form.mjs', contentType: 'text/javascript; charset=utf-8', cacheControl: 'public, max-age=300' }],
  ['/trip-request-form.mjs', { file: 'trip-request-form.mjs', contentType: 'text/javascript; charset=utf-8', cacheControl: 'public, max-age=300' }],
  ['/session-generation.mjs', { file: 'session-generation.mjs', contentType: 'text/javascript; charset=utf-8', cacheControl: 'public, max-age=300' }],
  ['/src/vn-time.mjs', { file: 'vn-time.mjs', source: true, contentType: 'text/javascript; charset=utf-8', cacheControl: 'public, max-age=300' }],
  ['/styles.css', { file: 'styles.css', contentType: 'text/css; charset=utf-8', cacheControl: 'public, max-age=300' }]
]);

function json(status, body) {
  return { status, headers: { ...securityHeaders, 'content-type': 'application/json' }, body };
}

export function createWebApp({ api, publicDirectory = defaultPublicDirectory, sourceDirectory = defaultSourceDirectory }) {
  if (!api || typeof api.handle !== 'function') throw new TypeError('An API handler is required.');
  return {
    async handle(request) {
      if (request.method === 'GET' && request.path === '/healthz') return json(200, { status: 'ok' });
      const asset = request.method === 'GET' ? assets.get(request.path) : null;
      if (asset) {
        const body = await readFile(new URL(asset.file, asset.source ? sourceDirectory : publicDirectory), 'utf8');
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
