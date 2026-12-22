import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { findSecrets, scanDeployment } from '../scripts/scan-deployed-js.mjs';

// The red-team attack "a search of your deployed JavaScript for the key"
// (PA#4, criteria 3 and 5): every script the deployment's page loads, from
// its own origin, at most one request a second. The tests run a site on
// localhost; nothing leaves this machine. The keys below are made up.

const fakeKey = `sk-ant-api03-${'A'.repeat(90)}`;

test('key-shaped strings are found and shown masked, never in full', () => {
  const found = findSecrets(`const a = "${fakeKey}"; const b = "AIza${'b'.repeat(35)}"; headers["x-api-key"] = k;`);
  assert.deepEqual(found.map((entry) => entry.kind).sort(), ['anthropic-key', 'google-key', 'key-header']);
  for (const entry of found) assert.ok(!entry.match.includes('A'.repeat(20)) && !entry.match.includes('b'.repeat(20)), entry.match);
});

test('ordinary code has no finding', () => {
  assert.deepEqual(findSecrets('export function plan(request) { return fetch("/plans", { method: "POST", body: JSON.stringify(request) }); }'), []);
});

test('the scan reads the page and each same-origin script it loads, one request a second, and reports where each finding is', async () => {
  const hits = [];
  const server = createServer((request, response) => {
    hits.push({ url: request.url, at: Date.now() });
    const pages = {
      '/': '<html><script type="module" src="/app.js"></script><script src="https://cdn.example.invalid/lib.js"></script></html>',
      '/app.js': 'import { form } from "./form.mjs"; form();',
      '/form.mjs': `export const form = () => fetch("https://api.anthropic.com", { headers: { "x-api-key": "${fakeKey}" } });`
    };
    if (!pages[request.url]) return response.writeHead(404).end();
    response.writeHead(200, { 'content-type': request.url === '/' ? 'text/html' : 'text/javascript' }).end(pages[request.url]);
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  try {
    const report = await scanDeployment(`http://127.0.0.1:${server.address().port}/`, { delayMs: 50 });
    assert.deepEqual(hits.map((hit) => hit.url), ['/', '/app.js', '/form.mjs'], 'the other origin is never fetched');
    for (let index = 1; index < hits.length; index += 1) assert.ok(hits[index].at - hits[index - 1].at >= 45, 'requests are spaced');
    assert.deepEqual(report.scripts.map((script) => script.path), ['/app.js', '/form.mjs']);
    assert.deepEqual(report.findings.map((finding) => [finding.path, finding.kind]).sort(), [['/form.mjs', 'anthropic-key'], ['/form.mjs', 'key-header'], ['/form.mjs', 'model-host']]);
    assert.ok(report.skipped.includes('https://cdn.example.invalid/lib.js'));
  } finally {
    await new Promise((resolve) => { server.close(resolve); });
  }
});
