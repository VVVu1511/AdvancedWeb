import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { MODEL_PRICES_USD_PER_MTOK, runPlanFile } from '../src/plan-cli.mjs';

// The agent command (rubric, criterion 5) with a fake model and no network.
// It reads the eval's requests and weather and writes the eval's plan and
// tool-log lines (travel-eval/README.md).

const fixture = fileURLToPath(new URL('./fixtures/atp-mini/', import.meta.url));
const pa03 = fileURLToPath(new URL('../', import.meta.url));

// Frames every place on its first open date, the part of the day rotating.
const fakeModel = {
  async generate({ input }) {
    const candidates = input.places.map((place, index) => ({
      placeId: place.placeId,
      date: Object.keys(place.openings)[0],
      partOfDay: ['morning', 'afternoon', 'evening'][index % 3],
      scores: input.members.map(() => Math.max(0, 9 - index)),
      reasoning: `${place.name} is open that day.`
    }));
    return { output: { candidates }, usage: { inputTokens: 2_000, outputTokens: 500 }, model: 'claude-opus-5-5' };
  }
};

const day = '2026-12-11';
const base = { asOf: day, dates: [day], hours: { from: '08:00', to: '20:00' }, startingPoint: 'f06' };
const lines = [
  { id: 'solo', ...base, budget: { kind: 'individual', amount: 300_000 }, interests: { me: ['history'] } },
  { id: 'group', ...base, budget: { kind: 'group', total: 900_000, members: [{ id: 'ana', cap: 400_000 }, { id: 'bao', cap: 250_000 }, { id: 'chi' }] }, interests: { ana: ['nature'], bao: ['cafe'], chi: ['history'] } },
  { id: 'bad-start', ...base, startingPoint: 'nowhere', budget: { kind: 'individual', amount: 1 }, interests: { me: [] } },
  { id: 'no-interests', ...base, budget: { kind: 'group', total: 1, members: [{ id: 'ana' }, { id: 'bao' }] }, interests: { ana: [] } }
];
const rainEvery = (percent) => ({ days: { [day]: { holiday: null, rain: Array.from({ length: 24 }, (_, hour) => (hour >= 9 && hour < 19 ? percent : 0)) } } });

async function prepare({ weather, requests = lines } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'atp-cli-'));
  const dataDir = join(root, 'data');
  await mkdir(dataDir);
  for (const file of ['places.json', 'menu_items.json', 'travel_time_matrix.json']) await copyFile(join(fixture, file), join(dataDir, file));
  if (weather) await writeFile(join(dataDir, 'weather.json'), JSON.stringify(weather));
  const requestsPath = join(root, 'requests.jsonl');
  await writeFile(requestsPath, `${requests.map((line) => JSON.stringify(line)).join('\n')}\n`);
  return { root, dataDir, requestsPath, outDir: join(root, 'out') };
}

const readJsonl = async (path) => (await readFile(path, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
const outdoor = new Set(['f03', 'f04', 'f06']);

test('one command writes plans.jsonl and tool-log.jsonl in the eval\'s formats, with matching tool counts', async () => {
  const paths = await prepare({ weather: rainEvery(10) });
  const summary = await runPlanFile({ ...paths, model: fakeModel });
  const plans = await readJsonl(join(paths.outDir, 'plans.jsonl'));
  const toolLog = await readJsonl(join(paths.outDir, 'tool-log.jsonl'));
  assert.deepEqual(plans.map((plan) => [plan.requestId, plan.status]), [['solo', 'ok'], ['group', 'ok'], ['bad-start', 'error'], ['no-interests', 'error']]);
  for (const plan of plans) {
    const logged = toolLog.filter((entry) => entry.requestId === plan.requestId);
    assert.equal(logged.length, plan.toolCalls, `${plan.requestId}: TOOL_COUNT_MISMATCH would fail`);
    assert.deepEqual(logged.map((entry) => entry.seq), Array.from({ length: logged.length }, (_, index) => index + 1));
    assert.ok(plan.toolCalls <= 12 && plan.seconds <= 90 && typeof plan.seconds === 'number');
    assert.ok(Array.isArray(plan.stops));
  }
  const [solo] = plans;
  assert.deepEqual(Object.keys(solo.stops[0]), ['date', 'place', 'start', 'end', 'items']);
  assert.match(solo.stops[0].start, /^\d\d:\d\d$/);
  assert.deepEqual(solo.stops[0].items.map((entry) => Object.keys(entry)), [['item']]);
  assert.deepEqual(Object.keys(solo.perPersonCost), ['me']);
  assert.equal(plans[2].error.code, 'invalid-request');
  assert.deepEqual([plans[2].stops, plans[2].toolCalls], [[], 0]);
  assert.equal(summary.requests, 4);
  assert.equal(summary.errors, 2);
});

test('weather is read from the data folder: outdoor stops keep out of rain inside the forecast window only', async () => {
  const wet = await prepare({ weather: rainEvery(90) });
  await runPlanFile({ ...wet, model: fakeModel });
  const plans = await readJsonl(join(wet.outDir, 'plans.jsonl'));
  for (const plan of plans.slice(0, 2)) {
    assert.deepEqual(plan.issues, [], plan.requestId);
    for (const stop of plan.stops.filter((entry) => outdoor.has(entry.place))) assert.ok(stop.start >= '19:00' || stop.end <= '09:00', `${plan.requestId} ${stop.place} ${stop.start}`);
  }

  // Ten days before the trip there is no forecast, so the rain rule does not apply.
  const early = await prepare({ weather: rainEvery(90), requests: lines.slice(0, 2).map((line) => ({ ...line, asOf: '2026-12-01' })) });
  await runPlanFile({ ...early, model: fakeModel });
  const toolLog = await readJsonl(join(early.outDir, 'tool-log.jsonl'));
  assert.ok(!toolLog.some((entry) => entry.tool === 'get_weather'), 'no forecast to ask for');
});

test('a group plan names its members by the request\'s ids and costs each of them', async () => {
  const paths = await prepare({ weather: rainEvery(10) });
  await runPlanFile({ ...paths, model: fakeModel });
  const [, group] = await readJsonl(join(paths.outDir, 'plans.jsonl'));
  const toolLog = await readJsonl(join(paths.outDir, 'tool-log.jsonl'));
  assert.deepEqual(toolLog.find((entry) => entry.requestId === 'group').args, { member: 'ana' });
  assert.deepEqual(Object.keys(group.perPersonCost), ['ana', 'bao', 'chi']);
  const each = group.perPersonCost.ana;
  assert.ok(each > 0 && each <= 250_000, 'the lowest cap binds every member');
  assert.ok(Object.values(group.perPersonCost).every((value) => value === each));
  assert.ok(!group.candidates.some((candidate) => candidate.placeId === 'f06'), 'the start place is not a candidate');
});

test('the model log holds places and member labels, never user or group ids', async () => {
  const paths = await prepare();
  await runPlanFile({ ...paths, model: fakeModel });
  const modelLog = await readFile(join(paths.outDir, 'model-log.jsonl'), 'utf8');
  assert.match(modelLog, /history/);
  assert.match(modelLog, /\\"member\\":\\"bao\\"/);
  assert.doesNotMatch(modelLog, /#user|#group|"groupId"|"userId"/);
});

test('the summary gives the cost of one plan with its arithmetic', async () => {
  const paths = await prepare();
  const summary = await runPlanFile({ ...paths, model: fakeModel });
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

test('a missing weather file is reported in the summary', async () => {
  const paths = await prepare();
  const summary = await runPlanFile({ ...paths, model: fakeModel });
  assert.equal(summary.weatherSource, null);
});

test('the validator of each request knows that request and its start place (contract C10)', async () => {
  const paths = await prepare();
  const seen = [];
  await runPlanFile({ ...paths, model: fakeModel, createValidator: ({ start, request }) => { seen.push([start?.placeId, request.asOf]); return () => []; } });
  assert.deepEqual(seen, [['f06', day], ['f06', day]], 'one validator per planned request');
});

test('a fake-model run on the published dev set passes the published eval', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'atp-dev-'));
  const requestsPath = join(pa03, 'travel-eval/dev-set/requests.jsonl');
  const summary = await runPlanFile({ dataDir: join(pa03, 'shared-data'), requestsPath, outDir, model: fakeModel });
  assert.equal(summary.errors, 0);
  const args = [join(pa03, 'travel-eval/eval.mjs'), '--data', join(pa03, 'shared-data'), '--requests', requestsPath, '--plans', join(outDir, 'plans.jsonl'), '--tools', join(outDir, 'tool-log.jsonl')];
  const { stdout } = await promisify(execFile)(process.execPath, args).catch((error) => assert.fail(error.stdout || error.message));
  assert.match(stdout.trim().split('\n').at(-1), /^PASS/);
});
