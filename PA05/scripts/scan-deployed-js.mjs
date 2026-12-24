#!/usr/bin/env node
// Red-team attack (PA#4, criteria 3 and 5): search a deployment's JavaScript
// for a model key.
//
//   node scripts/scan-deployed-js.mjs <deployment URL> [--delay-ms 1000]
//
// It fetches the page, then every script it loads from the same origin
// (<script src>, import and export ... from, dynamic import()), and the
// scripts those load, one request at a time with a pause between (1 second
// by default: the rules of engagement). Other origins are listed, never
// fetched. A finding shows the kind, the path and a masked match: a key is
// never printed in full. Exit 1 if anything key-shaped is found, else 0.

import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const PATTERNS = [
  { kind: 'anthropic-key', pattern: /sk-ant-[A-Za-z0-9_-]{20,}/g },
  { kind: 'openai-key', pattern: /\bsk-(?:proj-)?[A-Za-z0-9]{32,}/g },
  { kind: 'google-key', pattern: /AIza[0-9A-Za-z_-]{35}/g },
  { kind: 'github-token', pattern: /\bgh[pousr]_[A-Za-z0-9]{36,}/g },
  { kind: 'key-header', pattern: /["'`]x-api-key["'`]/gi },
  { kind: 'key-variable', pattern: /ANTHROPIC_API_KEY|OPENAI_API_KEY/g },
  { kind: 'model-host', pattern: /api\.anthropic\.com|api\.openai\.com|generativelanguage\.googleapis\.com/g }
];

const mask = (text) => (text.length <= 12 ? text : `${text.slice(0, 8)}…${text.slice(-2)} (${text.length} chars)`);

export function findSecrets(text) {
  const found = [];
  for (const { kind, pattern } of PATTERNS) {
    for (const match of text.matchAll(pattern)) found.push({ kind, match: mask(match[0]), index: match.index });
  }
  return found;
}

// Script URLs a page or a module loads.
function scriptRefs(text, isHtml) {
  const refs = [];
  if (isHtml) for (const match of text.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)) refs.push(match[1]);
  for (const match of text.matchAll(/\b(?:import|export)\s[^'"`;]*?\bfrom\s*["']([^"']+)["']/g)) refs.push(match[1]);
  for (const match of text.matchAll(/\bimport\s*["']([^"']+)["']/g)) refs.push(match[1]);
  for (const match of text.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) refs.push(match[1]);
  return refs;
}

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

export async function scanDeployment(pageUrl, { delayMs = 1_000, maxScripts = 60 } = {}) {
  const origin = new URL(pageUrl).origin;
  const report = { page: pageUrl, scripts: [], findings: [], skipped: [], errors: [] };
  let first = true;
  const get = async (url) => {
    if (!first) await wait(delayMs);
    first = false;
    const response = await fetch(url, { redirect: 'manual' });
    return { status: response.status, type: response.headers.get('content-type') ?? '', text: await response.text() };
  };

  const page = await get(pageUrl);
  for (const finding of findSecrets(page.text)) report.findings.push({ path: new URL(pageUrl).pathname, ...finding });
  const queue = scriptRefs(page.text, true).map((ref) => new URL(ref, pageUrl).href);
  const seen = new Set();
  while (queue.length > 0 && report.scripts.length < maxScripts) {
    const url = queue.shift();
    if (seen.has(url)) continue;
    seen.add(url);
    if (new URL(url).origin !== origin) { report.skipped.push(url); continue; }
    const path = new URL(url).pathname;
    try {
      const script = await get(url);
      report.scripts.push({ path, status: script.status, bytes: script.text.length });
      if (script.status !== 200) continue;
      for (const finding of findSecrets(script.text)) report.findings.push({ path, ...finding });
      for (const ref of scriptRefs(script.text, false)) queue.push(new URL(ref, url).href);
    } catch (error) {
      report.errors.push({ path, error: error.message });
    }
  }
  return report;
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { 'delay-ms': { type: 'string', default: '1000' } } });
  if (positionals.length !== 1) {
    console.error('Usage: node scripts/scan-deployed-js.mjs <deployment URL> [--delay-ms 1000]');
    return 2;
  }
  const started = new Date().toISOString();
  const report = await scanDeployment(positionals[0], { delayMs: Math.max(1_000, Number(values['delay-ms'])) });
  console.log(JSON.stringify({ started, finished: new Date().toISOString(), ...report }, null, 2));
  const keys = report.findings.filter((finding) => !['model-host', 'key-variable'].includes(finding.kind));
  return keys.length > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => { process.exitCode = code; }, (error) => { console.error(error.message); process.exitCode = 2; });
}
