import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { MODEL_PRICES_USD_PER_MTOK, runPlanFile } from '../src/plan-cli.mjs';

// The agent command (rubric, criterion 5) with a fake model and no network.

const fixture = fileURLToPath(new URL('./fixtures/atp-mini/', import.meta.url));
const stops = [
  { placeId: 'f01', itemIds: ['f01-m1'], startAt: '2026-12-11T09:00:00+07:00', endAt: '2026-12-11T11:00:00+07:00' },
  { placeId: 'f03', itemIds: ['f03-m1'], startAt: '2026-12-11T15:00:00+07:00', endAt: '2026-12-11T16:00:00+07:00' }
];
const fakeModel = {
  async generate({ task, input }) {
    const output = task === 'score'
      ? { candidates: input.places.map((place) => ({ placeId: place.placeId, date: input.trip.dates[0], partOfDay: 'morning', scores: input.members.map(() => 7), reasoning: `${place.name} is open that day.` })) }
      : { stops };
    return { output, usage: { inputTokens: 2_000, outputTokens: 500 }, model: 'claude-opus-5-5' };
  }
};
// A stand-in for the backend validator: the rain rule only, from the weather it is given.
const createValidator = ({ data, weather }) => ({ plan }) => plan.stops
  .map((stop, stopIndex) => ({ stop, stopIndex }))
  .filter(({ stop }) => data.place(stop.placeId).indoor_outdoor === 'outdoor' && weather.maxRainProbabilityDuring(stop.startAt, stop.endAt) > 0.6)
  .map(({ stopIndex }) => ({ rule: 'rain', stopIndex, detail: 'rain' }));

const lines = [
  { id: 'solo', request: { dates: ['2026-12-11'], dayStart: '08:00', dayEnd: '20:00', budget: { kind: 'individual', amountVnd: 300_000 } }, members: [{ interests: ['history'], visitedPlaceIds: [] }] },
  { id: 'group', request: { dates: ['2026-12-11'], dayStart: '08:00', dayEnd: '20:00', budget: { kind: 'group', totalVnd: 900_000, memberCapsVnd: [400_000, 250_000, 300_000] } }, members: [{ interests: ['nature'], visitedPlaceIds: [] }, { interests: ['cafe'], visitedPlaceIds: [] }, { interests: ['history'], visitedPlaceIds: ['f01'] }], confirm: { pinnedPlaceIds: ['f03'], removedPlaceIds: ['f05'] } },
  { id: 'caps-mismatch', request: { dates: ['2026-12-11'], dayStart: '08:00', dayEnd: '20:00', budget: { kind: 'group', totalVnd: 900_000, memberCapsVnd: [400_000] } }, members: [{ interests: [], visitedPlaceIds: [] }, { interests: [], visitedPlaceIds: [] }] },
  { id: 'identity-in-request', request: { dates: ['2026-12-11'], dayStart: '08:00', dayEnd: '20:00', budget: { kind: 'individual', amountVnd: 1 }, userId: 'someone' }, members: [{ interests: [], visitedPlaceIds: [] }] }
];

async function prepare({ weather } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'atp-cli-'));
  const dataDir = join(root, 'data');
  await import('node:fs/promises').then(({ mkdir }) => mkdir(dataDir));
  for (const file of ['places.json', 'menu_items.json', 'travel_time_matrix.json']) await copyFile(join(fixture, file), join(dataDir, file));
  if (weather) await writeFile(join(dataDir, 'weather.json'), JSON.stringify(weather));
  const requestsPath = join(root, 'requests.jsonl');
  await writeFile(requestsPath, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
  return { root, dataDir, requestsPath, outDir: join(root, 'out') };
}

const readJsonl = async (path) => (await readFile(path, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));

test('one command writes plans.jsonl and tool-log.jsonl, with matching tool counts', async () => {
  const paths = await prepare({ weather: { hourly: [{ hour: '2026-12-11T15:00:00+07:00', rainProbability: 0.9 }], holidays: [] } });
  const summary = await runPlanFile({ ...paths, model: fakeModel, createValidator });
  const plans = await readJsonl(join(paths.outDir, 'plans.jsonl'));
  const toolLog = await readJsonl(join(paths.outDir, 'tool-log.jsonl'));
  assert.deepEqual(plans.map((plan) => [plan.requestId, plan.status]), [['solo', 'limit-warning'], ['group', 'limit-warning'], ['caps-mismatch', 'error'], ['identity-in-request', 'error']]);
  for (const plan of plans) {
    const logged = toolLog.filter((entry) => entry.requestId === plan.requestId);
    assert.equal(logged.length, plan.toolCalls, `${plan.requestId}: TOOL_COUNT_MISMATCH would fail`);
    assert.ok(logged.every((entry) => entry.elapsedMs / 1000 <= plan.seconds), plan.requestId);
  }
  assert.equal(summary.requests, 4);
  assert.equal(summary.errors, 2);
});

test('weather is read from the data folder, so the rain rule repeats offline', async () => {
  const paths = await prepare({ weather: { hourly: [{ hour: '2026-12-11T15:00:00+07:00', rainProbability: 0.9 }], holidays: [] } });
  await runPlanFile({ ...paths, model: fakeModel, createValidator });
  const [solo] = await readJsonl(join(paths.outDir, 'plans.jsonl'));
  assert.deepEqual(solo.issues.map((issue) => issue.rule), ['rain'], 'f03 is outdoors at 15:00 with 90% rain');
  assert.equal(solo.limitHit, 'repair-rounds');
  assert.equal(solo.warning.rule, 'limit-warning');

  const dry = await prepare({ weather: { hourly: [{ hour: '2026-12-11T15:00:00+07:00', rainProbability: 0.1 }], holidays: [] } });
  await runPlanFile({ ...dry, model: fakeModel, createValidator });
  const [dryPlan] = await readJsonl(join(dry.outDir, 'plans.jsonl'));
  assert.equal(dryPlan.status, 'ok');
  assert.deepEqual(dryPlan.schedule, { stops });
});

test('a group plan confirms the pins and removals given with the request, and splits spending', async () => {
  const paths = await prepare({ weather: { hourly: [{ hour: '2026-12-11T15:00:00+07:00', rainProbability: 0.1 }], holidays: [] } });
  await runPlanFile({ ...paths, model: fakeModel, createValidator });
  const [, group] = await readJsonl(join(paths.outDir, 'plans.jsonl'));
  assert.equal(group.status, 'ok');
  assert.deepEqual(group.confirmed, { pinnedPlaceIds: ['f03'], removedPlaceIds: ['f05'] });
  assert.ok(!group.candidates.some((candidate) => candidate.placeId === 'f06'));
  assert.deepEqual(group.spending, { perPersonVnd: 60_000, partySize: 3, groupTotalVnd: 180_000, perStop: [
    { placeId: 'f01', itemIds: ['f01-m1'], perPersonVnd: 60_000 },
    { placeId: 'f03', itemIds: ['f03-m1'], perPersonVnd: 0 }
  ] });
});

test('the model log holds places and interests, never user or group ids', async () => {
  const paths = await prepare();
  await runPlanFile({ ...paths, model: fakeModel, createValidator });
  const modelLog = await readFile(join(paths.outDir, 'model-log.jsonl'), 'utf8');
  assert.match(modelLog, /history/);
  assert.doesNotMatch(modelLog, /solo-member|group-member|"groupId"|"userId"/);
});

test('the summary gives the cost of one plan with its arithmetic', async () => {
  const paths = await prepare();
  const summary = await runPlanFile({ ...paths, model: fakeModel, createValidator });
  const price = MODEL_PRICES_USD_PER_MTOK['claude-opus-5-5'];
  assert.deepEqual(price, { input: 4, output: 20 });
  const plans = await readJsonl(join(paths.outDir, 'plans.jsonl'));
  const planned = plans.filter((plan) => plan.status !== 'error');
  const inputTokens = planned.reduce((total, plan) => total + plan.inputTokens, 0);
  const outputTokens = planned.reduce((total, plan) => total + plan.outputTokens, 0);
  const expected = (inputTokens * price.input + outputTokens * price.output) / 1e6;
  assert.equal(summary.costUsd, Number(expected.toFixed(6)));
  assert.equal(summary.costPerPlanUsd, Number((expected / planned.length).toFixed(6)));
  assert.match(summary.costArithmetic, /× \$4\/M/);
  const written = JSON.parse(await readFile(join(paths.outDir, 'summary.json'), 'utf8'));
  assert.equal(written.costUsd, summary.costUsd);
});

test('a missing weather file is reported, and every hour is unknown rather than dry', async () => {
  const paths = await prepare();
  const summary = await runPlanFile({ ...paths, model: fakeModel, createValidator });
  assert.equal(summary.weatherSource, null);
  const [solo] = await readJsonl(join(paths.outDir, 'plans.jsonl'));
  assert.equal(solo.status, 'ok', 'the stand-in validator passes unknown weather; the real one reports it');
});

test('without a stand-in the command checks plans with the backend validator (contract C10)', async () => {
  const paths = await prepare({ weather: { hourly: [{ hour: '2026-12-11T15:00:00+07:00', rainProbability: 0.9 }], holidays: [] } });
  await runPlanFile({ ...paths, model: fakeModel });
  const [solo] = await readJsonl(join(paths.outDir, 'plans.jsonl'));
  assert.equal(solo.requestId, 'solo');
  assert.deepEqual(solo.issues.map((issue) => issue.rule), ['rain'], 'the outdoor stop at 15:00 is in rain');
});

test('the validator of each request knows that request\'s start place', async () => {
  const paths = await prepare();
  const starts = [];
  await runPlanFile({ ...paths, model: fakeModel, createValidator: ({ start }) => { starts.push(start); return () => []; } });
  assert.deepEqual(starts, [null, null], 'one validator per planned request; neither request has a start');
});
