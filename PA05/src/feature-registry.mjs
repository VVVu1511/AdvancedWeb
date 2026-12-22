import { readdir } from 'node:fs/promises';

// Features plug in by file (docs/pa5-contracts.md, E3). Every .mjs file in
// src/features exports
//
//   export const prefix = '/posts';
//   export function createFeature(context) { return { handle(request) } }
//
// and serves its prefix and everything under it. Adding a feature adds a file;
// application.mjs and server.mjs stay as they are. handle returns a response,
// or null for 404.

const prefixPattern = /^\/[a-z][a-z0-9-]*$/;
const taken = new Set(['/session', '/places', '/groups', '/group-invites', '/plans', '/healthz', '/nav.json', '/src']);

export async function loadFeatures(context, { directory = new URL('./features/', import.meta.url) } = {}) {
  const files = (await readdir(directory)).filter((file) => file.endsWith('.mjs')).sort();
  const features = new Map();
  for (const file of files) {
    const { prefix, createFeature } = await import(new URL(file, directory).href);
    if (!prefixPattern.test(prefix ?? '') || typeof createFeature !== 'function') throw new Error(`Feature ${file} must export a prefix such as "/posts" and createFeature.`);
    if (taken.has(prefix) || features.has(prefix)) throw new Error(`Feature ${file} uses the prefix ${prefix}, which is taken.`);
    const feature = await createFeature(context);
    if (typeof feature?.handle !== 'function') throw new Error(`Feature ${file} must return a handle function.`);
    features.set(prefix, feature);
  }
  return Object.freeze({
    prefixes: Object.freeze([...features.keys()]),
    match: (path) => features.get(`/${path.split('/')[1]}`) ?? null
  });
}
