import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AGENT_LIMITS, createAgent } from '../src/agent.mjs';
import { createTools } from '../src/agent-tools.mjs';
import { loadPlaceData } from '../src/place-data.mjs';
import { createPlanValidator } from '../src/plan-validation.mjs';
import { createProfileStore } from '../src/profiles.mjs';
import { createWeatherTable } from '../src/weather.mjs';

// Three evenings from a start place leave phase B six tool calls: two for
// the final cost and check, and a ride and a menu for each day's first stop.
// Not one call is spare. If a day's first try is a place that closes soon
// after the trip hours open (a museum open until 17:30), the ride is fetched,
// the stay no longer fits after it, and the day has no call left for a
// second try: the plan breaks the one-stop-a-day rule. A day's first stop
// with no call to spare goes first to a framed place that still fits after
// a long ride; the model's order is kept among those.

const published = await loadPlaceData(fileURLToPath(new URL('../shared-data/', import.meta.url)));
const profiles = createProfileStore([{ userId: 'u1', interests: ['entertainment', 'history'], visitedPlaceIds: [] }]);
const budget = { kind: 'individual', amountVnd: 100_000 };
const ctx = { userId: 'u1', groupId: null, budget, member: 'me', party: [{ label: 'me', interests: ['entertainment', 'history'] }] };
const dates = ['2026-12-14', '2026-12-15', '2026-12-16'];
const request = { dates, dayStart: '17:00', dayEnd: '23:30', budget, interests: [], start: { placeId: 'p143' }, asOf: '2026-12-14' };

// The model frames these, in this order, all in the evening: the museum p001
// (open until 17:30) first on the 14th.
const frame = [
  ['p001', '2026-12-14'], ['p006', '2026-12-15'], ['p012', '2026-12-16'], ['p013', '2026-12-14'],
  ['p014', '2026-12-15'], ['p016', '2026-12-16'], ['p025', '2026-12-14'], ['p028', '2026-12-15'],
  ['p032', '2026-12-16'], ['p033', '2026-12-14'], ['p034', '2026-12-15'], ['p037', '2026-12-16']
];

function setup() {
  const weather = createWeatherTable([]);
  const tools = createTools({ data: published, profiles, groupMembers: () => null, weather, validatePlan: createPlanValidator({ data: published, weather, request, start: request.start }) });
  const toolLog = [];
  const model = {
    async generate({ input }) {
      const offered = new Map(input.places.map((place) => [place.placeId, place]));
      // On a one-day trip every place is framed on that day.
      const onTrip = (date) => (input.trip.dates.includes(date) ? date : input.trip.dates[0]);
      const candidates = frame.map(([placeId, date]) => [placeId, onTrip(date)]).filter(([placeId, date]) => offered.get(placeId)?.openings[date])
        .map(([placeId, date]) => ({ placeId, date, partOfDay: 'evening', scores: [5], reasoning: 'Fits the interests.' }));
      return { output: { candidates }, usage: { inputTokens: 10, outputTokens: 5 } };
    }
  };
  return { agent: createAgent({ tools, model, onToolCall: (entry) => toolLog.push(entry) }), toolLog };
}

test('three evenings with no call to spare: every day still gets a stop, inside 12 calls', async () => {
  const { agent, toolLog } = setup();
  const proposal = await agent.proposeCandidates({ ctx, request });
  assert.equal(proposal.candidates[0].placeId, 'p001', 'the museum is framed first on the 14th');
  const built = await agent.buildSchedule({ ctx, request, candidates: proposal.candidates, memo: proposal.memo, run: proposal.run });
  const days = new Set(built.schedule.stops.map((stop) => stop.startAt.slice(0, 10)));
  assert.deepEqual([...days].sort(), dates);
  assert.deepEqual(built.issues, []);
  assert.ok(toolLog.length <= AGENT_LIMITS.maxToolCalls, `${toolLog.length} calls`);
});

test('with calls to spare, the model\'s order is kept: the first framed place is tried first', async () => {
  const { agent, toolLog } = setup();
  const oneDay = { ...request, dates: ['2026-12-14'] };
  const proposal = await agent.proposeCandidates({ ctx, request: oneDay });
  await agent.buildSchedule({ ctx, request: oneDay, candidates: proposal.candidates, memo: proposal.memo, run: proposal.run });
  const firstRide = toolLog.find((entry) => entry.tool === 'get_travel_time');
  assert.equal(firstRide.args.to, proposal.candidates[0].placeId);
});
