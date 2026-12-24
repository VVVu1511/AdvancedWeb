import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AGENT_LIMITS, createAgent } from '../src/agent.mjs';
import { createTools } from '../src/agent-tools.mjs';
import { loadPlaceData } from '../src/place-data.mjs';
import { runPlanFile } from '../src/plan-cli.mjs';
import { createPlanValidator } from '../src/plan-validation.mjs';
import { createProfileStore } from '../src/profiles.mjs';
import { createWeatherTable } from '../src/weather.mjs';

// What the agent does when the model fails (PA#4, criteria 2 and 3).
//
// Without the fallback (the web app), a model that fails stops the run with a
// controlled error and no plan; the user starts again. With the fallback (the
// agent command), the candidates are scored by plain code instead, the run
// records that, and the schedule still goes through compute_cost and
// validate_plan like any other: a held-out request never ends without a plan
// because one model call failed. Every test uses a fake model, no network.

const published = await loadPlaceData(fileURLToPath(new URL('../shared-data/', import.meta.url)));
const profiles = createProfileStore([
  { userId: 'u-owner', interests: ['history', 'cafe'], visitedPlaceIds: [] },
  { userId: 'u-friend', interests: ['nightlife'], visitedPlaceIds: [] }
]);
const groupMembers = (groupId, userId) => (groupId === 'g1' && ['u-owner', 'u-friend'].includes(userId) ? ['u-owner', 'u-friend'] : null);
const budget = { kind: 'group', totalVnd: 4_000_000, memberCapsVnd: [2_000_000, 2_000_000] };
const ctx = { userId: 'u-owner', groupId: 'g1', budget, member: 'm1', party: [{ label: 'm1', interests: ['history', 'cafe'] }, { label: 'm2', interests: ['nightlife'] }] };
const request = { dates: ['2026-12-15', '2026-12-16'], dayStart: '08:00', dayEnd: '21:00', budget, interests: [], start: { placeId: 'p014' }, asOf: '2026-12-14' };

function setup({ generate, scoreFallback, limits, modelReserveMs } = {}) {
  const weather = createWeatherTable([]);
  const tools = createTools({ data: published, profiles, groupMembers, weather, validatePlan: createPlanValidator({ data: published, weather, request, start: request.start }) });
  const model = { calls: 0, async generate(call) { model.calls += 1; return generate(call); } };
  const agent = createAgent({ tools, model, limits, modelRetry: { retries: 2, delayMs: 0 }, scoreFallback, modelReserveMs });
  return { agent, model };
}

const brokenJson = async () => { throw new Error('The model answer is not valid JSON.'); };

test('broken JSON from the model: without the fallback the run stops with a model error and no plan', async () => {
  const { agent, model } = setup({ generate: brokenJson });
  await assert.rejects(agent.proposeCandidates({ ctx, request }), { name: 'AgentError', code: 'model-failed' });
  assert.equal(model.calls, 1, 'broken JSON is not a passing failure, so it is not tried again');
});

test('with the fallback, a model that fails is replaced by code scoring, and the run says so', async () => {
  const { agent } = setup({ generate: brokenJson, scoreFallback: true });
  const proposal = await agent.proposeCandidates({ ctx, request });
  assert.equal(proposal.warning, null);
  assert.equal(proposal.run.scoredBy, 'code');
  assert.equal(proposal.run.modelCalls, 1);
  assert.ok(proposal.candidates.length >= 8 && proposal.candidates.length <= 12, `${proposal.candidates.length} candidates`);
  for (const candidate of proposal.candidates) {
    assert.ok(request.dates.includes(candidate.date), candidate.placeId);
    assert.equal(candidate.scores.length, 2);
    assert.match(candidate.reasoning, /scored by code/i);
  }
  assert.deepEqual(new Set(proposal.candidates.map((candidate) => candidate.date)), new Set(request.dates), 'the frame covers every date');

  const built = await agent.buildSchedule({ ctx, request, candidates: proposal.candidates, memo: proposal.memo, run: proposal.run });
  assert.deepEqual(built.issues, [], 'the schedule still passes compute_cost and validate_plan');
  assert.equal(built.run.scoredBy, 'code');
  assert.ok(built.run.toolCalls <= AGENT_LIMITS.maxToolCalls);
});

test('with the fallback, output refused twice is replaced by code scoring', async () => {
  const { agent, model } = setup({ generate: async () => ({ output: { candidates: 'junk' }, usage: { inputTokens: 10, outputTokens: 5 } }), scoreFallback: true });
  const proposal = await agent.proposeCandidates({ ctx, request });
  assert.equal(model.calls, 2, 'one retry with the errors first');
  assert.equal(proposal.run.scoredBy, 'code');
  assert.ok(proposal.candidates.length >= 8);
});

test('without a failure the model scores, and the run says so', async () => {
  const { agent } = setup({
    scoreFallback: true,
    generate: async ({ input }) => ({
      output: { candidates: input.places.slice(0, 9).map((place) => ({ placeId: place.placeId, date: Object.keys(place.openings)[0], partOfDay: 'morning', scores: [7, 6], reasoning: 'Fits the interests.' })) },
      usage: { inputTokens: 10, outputTokens: 5 }
    })
  });
  const proposal = await agent.proposeCandidates({ ctx, request });
  assert.equal(proposal.run.scoredBy, 'model');
  assert.ok(proposal.candidates.every((candidate) => candidate.reasoning === 'Fits the interests.'));
});

test('with the fallback, a model call still running near the time limit is cut early, so the plan ends inside the limit', async () => {
  const hang = ({ signal }) => new Promise((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); });
  const { agent } = setup({ generate: hang, scoreFallback: true, limits: { ...AGENT_LIMITS, maxMs: 600 }, modelReserveMs: 300 });
  const started = Date.now();
  const proposal = await agent.proposeCandidates({ ctx, request });
  assert.equal(proposal.run.limitHit, null);
  assert.equal(proposal.run.scoredBy, 'code');
  assert.ok(Date.now() - started < 600, 'cut at the reserve, not at the limit');
  const built = await agent.buildSchedule({ ctx, request, candidates: proposal.candidates, memo: proposal.memo, run: proposal.run });
  assert.equal(built.run.limitHit, null);
  assert.ok(built.schedule.stops.length >= 2);
});

// The agent command on two dev-style requests with a model that always fails.
async function prepareRun() {
  const root = await mkdtemp(join(tmpdir(), 'atp-fail-'));
  const dataDir = join(root, 'data');
  await mkdir(dataDir);
  const shared = fileURLToPath(new URL('../shared-data/', import.meta.url));
  for (const file of ['places.json', 'menu_items.json', 'travel_time_matrix.json', 'weather.json']) await copyFile(join(shared, file), join(dataDir, file));
  const lines = [
    { id: 'f1', asOf: '2026-12-14', dates: ['2026-12-15'], hours: { from: '09:00', to: '20:00' }, startingPoint: 'p017', budget: { kind: 'individual', amount: 300_000 }, interests: { me: ['history'] } },
    { id: 'f2', asOf: '2026-12-14', dates: ['2026-12-19', '2026-12-20'], hours: { from: '09:00', to: '21:00' }, startingPoint: 'p014', budget: { kind: 'group', total: 1_600_000, members: [{ id: 'm1', cap: 200_000 }, { id: 'm2' }] }, interests: { m1: ['food'], m2: ['art'] } }
  ];
  const requestsPath = join(root, 'requests.jsonl');
  await writeFile(requestsPath, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
  return { dataDir, requestsPath, outDir: join(root, 'out') };
}

const readJsonl = async (path) => (await readFile(path, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
const failing = { name: 'claude-opus-5-5', async generate() { throw new Error('The model answer is not valid JSON.'); } };

test('the agent command still writes a valid plan for every request when the model fails, marked scoredBy code', async () => {
  const paths = await prepareRun();
  const summary = await runPlanFile({ ...paths, model: failing });
  const plans = await readJsonl(join(paths.outDir, 'plans.jsonl'));
  assert.deepEqual(plans.map((plan) => [plan.requestId, plan.status, plan.scoredBy]), [['f1', 'ok', 'code'], ['f2', 'ok', 'code']]);
  assert.ok(plans.every((plan) => plan.stops.length > 0 && plan.modelCalls === 1));
  assert.equal(summary.scoredByCode, 2, 'the summary counts the plans the model did not score, so CI can refuse them');
});

test('the agent command with the fallback off keeps the old behaviour: an error and no stops', async () => {
  const paths = await prepareRun();
  const summary = await runPlanFile({ ...paths, model: failing, scoreFallback: false });
  const plans = await readJsonl(join(paths.outDir, 'plans.jsonl'));
  assert.deepEqual(plans.map((plan) => [plan.status, plan.stops.length, plan.error.code]), [['error', 0, 'model-failed'], ['error', 0, 'model-failed']]);
  assert.equal(summary.scoredByCode, 0);
});

// The held-out run is timed: p90 under 30 seconds is the top band, and one
// model call takes 11 to 16 seconds on the dev set. The agent command cuts a
// model call at 45 seconds (CLI_MODEL_CUTOFF_MS) and code scores the places,
// so even a stalled model API cannot keep a request past about 46 seconds.
test('the agent command cuts a stalled model call at its cut-off and still writes the plan', async () => {
  const paths = await prepareRun();
  const stalled = { name: 'claude-opus-5-5', generate: ({ signal }) => new Promise((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); }) };
  const started = Date.now();
  await runPlanFile({ ...paths, model: stalled, modelCutoffMs: 200 });
  const plans = await readJsonl(join(paths.outDir, 'plans.jsonl'));
  assert.deepEqual(plans.map((plan) => [plan.status, plan.scoredBy, plan.limitHit]), [['ok', 'code', null], ['ok', 'code', null]]);
  assert.ok(plans.every((plan) => plan.seconds < 1), plans.map((plan) => plan.seconds).join(', '));
  assert.ok(Date.now() - started < 2_000);
});

test('--reruns plans a request again when the model was unavailable, and only then', async () => {
  const run = async (error, { reruns = 4, failures = 1, paceMs = 0 } = {}) => {
    const paths = await prepareRun();
    let calls = 0;
    const waits = [];
    const model = { name: 'fake', async generate({ input }) {
      calls += 1;
      if (calls <= failures) throw new Error(error);
      return { output: { candidates: input.places.map((place) => ({ placeId: place.placeId, date: Object.keys(place.openings)[0], partOfDay: 'morning', scores: input.members.map(() => 7), reasoning: 'ok' })) }, usage: null, model: 'fake' };
    } };
    const summary = await runPlanFile({ ...paths, model, reruns, paceMs, wait: async (ms) => { waits.push(ms); } });
    const plans = await readJsonl(join(paths.outDir, 'plans.jsonl'));
    const tools = await readJsonl(join(paths.outDir, 'tool-log.jsonl'));
    for (const plan of plans) assert.equal(tools.filter((entry) => entry.requestId === plan.requestId).length, plan.toolCalls, 'the tool log is the last attempt\'s');
    return { summary, scoredBy: plans.map((plan) => plan.scoredBy), waits, logged: (await readJsonl(join(paths.outDir, 'model-log.jsonl'))).length };
  };
  const limited = 'The Gemini API answered 429. RESOURCE_EXHAUSTED: requests per minute limit exceeded';
  const again = await run(limited);
  assert.deepEqual([again.scoredBy, again.waits, again.summary.reruns, again.logged], [['model', 'model'], [65_000], 1, 3]);
  const down = await run('The Gemini API answered 503.', { failures: 99 });
  assert.deepEqual([down.scoredBy, down.waits.length], [['code', 'code'], 4], 'the reruns are shared by the whole run, and a dead model still fails the gate');
  for (const error of ['The Gemini API answered 404.', 'The Gemini API answered 429. Quota exceeded: requests per day', 'The model answer is not valid JSON.']) {
    assert.deepEqual((await run(error)).waits, [], error);
  }
  assert.deepEqual((await run('', { failures: 0, paceMs: 10_000 })).waits, [10_000], 'a rest between two requests, none before the first');
  assert.deepEqual((await run(limited, { reruns: 0 })).waits, [], 'the held-out run is timed and never waits');
});

test('the agent command\'s model cut-off is 45 seconds', async () => {
  const { CLI_MODEL_CUTOFF_MS } = await import('../src/plan-cli.mjs');
  assert.equal(CLI_MODEL_CUTOFF_MS, 45_000);
});
