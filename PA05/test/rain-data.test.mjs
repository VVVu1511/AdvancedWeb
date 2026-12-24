import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url));
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

test('evals/rain-data keeps places, menu_items, and travel_time_matrix byte-for-byte identical to shared-data', async () => {
  for (const file of ['places.json', 'menu_items.json', 'travel_time_matrix.json']) {
    const sharedBuf = await read(`shared-data/${file}`);
    const rainBuf = await read(`evals/rain-data/${file}`);
    assert.equal(sha256(rainBuf), sha256(sharedBuf), file);
  }
});

test('evals/rain-data/weather.json has rain > 60% hours for rain cases', async () => {
  const weather = JSON.parse((await read('evals/rain-data/weather.json')).toString('utf8'));
  const hasHeavyRain = Object.values(weather.days ?? {}).some((day) =>
    Array.isArray(day.rain) && day.rain.some((pct) => pct > 60)
  );
  assert.ok(hasHeavyRain, 'expected at least one hour with rain > 60%');
});

test('evals/team/requests.jsonl and evals/rain/requests.jsonl are valid JSONL meeting minimum counts', async () => {
  const teamLines = (await read('evals/team/requests.jsonl'))
    .toString('utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.ok(teamLines.length >= 12, `expected >= 12 team requests, got ${teamLines.length}`);

  const rainLines = (await read('evals/rain/requests.jsonl'))
    .toString('utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.ok(rainLines.length >= 2, `expected >= 2 rain requests, got ${rainLines.length}`);
});
