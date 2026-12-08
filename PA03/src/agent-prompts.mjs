// Prompts and output schemas for the three model tasks of the agent
// (docs/agent.md). Everything the model reads comes from tool results:
// numbered members with their interests, and checked places. No user id,
// name, email or group id is ever put in a prompt.
//
// The output schemas use only what structured outputs accept (types, enum,
// required, additionalProperties: false). Ranges and counts are checked in
// code, in agent.mjs, never trusted.

const PARTS_OF_DAY = ['morning', 'afternoon', 'evening'];

export const SCORE_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['candidates'],
  properties: {
    candidates: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['placeId', 'date', 'partOfDay', 'scores', 'reasoning'],
        properties: {
          placeId: { type: 'string' },
          date: { type: 'string' },
          partOfDay: { type: 'string', enum: PARTS_OF_DAY },
          scores: { type: 'array', items: { type: 'integer' } },
          reasoning: { type: 'string' }
        }
      }
    }
  }
});

export const SCHEDULE_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['stops'],
  properties: {
    stops: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['placeId', 'itemIds', 'startAt', 'endAt'],
        properties: {
          placeId: { type: 'string' },
          itemIds: { type: 'array', items: { type: 'string' } },
          startAt: { type: 'string' },
          endAt: { type: 'string' }
        }
      }
    }
  }
});

const SCORE_SYSTEM = [
  'You help a group plan a trip in Ho Chi Minh City.',
  'You know only the trip data you are given. It comes from the backend tools: numbered members with their interests and places already visited, and checked places with their opening times and menus.',
  'For each place you propose, give every member a score from 0 to 10 for how well the place fits that member, in member order, and one sentence of reasoning that uses only facts from the data.',
  'Propose 8 to 12 places, or every place if there are fewer than 8. Give each one a trip date and a part of the day (morning, afternoon or evening) when it is open, so the proposals form a frame for each day.',
  'Prefer places no member has visited yet. Do not add up prices or estimate spending: the backend does that.'
].join(' ');

const SCHEDULE_RULES = [
  'Build the schedule as stops in time order. Each stop has a placeId from the places given, itemIds chosen from that place\'s own menu (1 to 8 item ids, what each member takes there), and startAt and endAt as ISO 8601 instants with the +07:00 offset.',
  'Every pinned place must be in the schedule. Use no place that is not in the list.',
  'Every visit must fit entirely inside one opening period listed for that place on that date, and inside the day window of that date.',
  'Between two stops, the time from the end of one to the start of the next must be at least the motorbike minutes from the first place to the next: travel.minutes[i][j] goes from travel.placeIds[i] to travel.placeIds[j], and the two directions can differ.',
  'Plan a visit close to the place\'s typical duration, and never shorter than 30 minutes.',
  'Do not put an outdoor place in any hour whose chance of rain is above the rain threshold. Hours without a forecast are unknown, not dry: prefer indoor places then.',
  'Choose items so that each member\'s spending stays within budget.perPersonLimitVnd and the group within budget.groupTotalLimitVnd. Do not write any total: the backend computes the money from the item ids.',
  'Follow the frame (date and part of day) of each place when you can.'
].join(' ');

const SCHEDULE_SYSTEM = `You build a day-by-day trip schedule in Ho Chi Minh City from checked data only. ${SCHEDULE_RULES}`;
const REPAIR_SYSTEM = `You repair a trip schedule in Ho Chi Minh City that the backend validator refused. ${SCHEDULE_RULES} Fix every issue listed, changing as little as possible, and return the whole corrected schedule.`;

function render(intro, input, errors) {
  const retry = errors?.length ? `\n\nYour previous answer was refused for these reasons. Correct them:\n- ${errors.join('\n- ')}` : '';
  return `${intro}${retry}\n\nTrip data (JSON):\n${JSON.stringify(input)}`;
}

function menuFor(menus, placeId) {
  return (menus.find((menu) => menu.placeId === placeId)?.items ?? []).map(({ itemId, name, kind, priceVnd }) => ({ itemId, name, kind, priceVnd }));
}

export function scoreInput({ request, members, places, menus }) {
  return {
    trip: { dates: [...request.dates], dayStart: request.dayStart, dayEnd: request.dayEnd, interests: [...(request.interests ?? [])] },
    members: members.map(({ member, interests, visitedPlaceIds }) => ({ member, interests, visitedPlaceIds })),
    places: places.map((place) => ({
      placeId: place.placeId,
      name: place.name,
      nameEn: place.nameEn,
      category: place.category,
      district: place.district,
      description: place.description,
      indoorOutdoor: place.indoorOutdoor,
      priceLevel: place.priceLevel,
      typicalDurationMin: place.typicalDurationMin,
      interests: place.interests,
      openings: place.openings ?? [],
      openingHoursNote: place.openingHoursNote,
      menu: menuFor(menus, place.placeId)
    }))
  };
}

export function scorePrompt(input, errors) {
  return { system: SCORE_SYSTEM, prompt: render('Score the places and propose the frame of the trip.', input, errors), schema: SCORE_SCHEMA, input };
}

export function budgetLimits(budget) {
  if (budget.kind === 'individual') return { partySize: 1, perPersonLimitVnd: budget.amountVnd, groupTotalLimitVnd: budget.amountVnd };
  return { partySize: budget.memberCapsVnd.length, perPersonLimitVnd: Math.min(...budget.memberCapsVnd), groupTotalLimitVnd: budget.totalVnd };
}

export function scheduleInput({ days, start, budget, members, candidates, memo, travel, forecast, pinnedPlaceIds }) {
  return {
    trip: { days, start },
    budget: budgetLimits(budget),
    members: members.map(({ member, interests }) => ({ member, interests })),
    pinnedPlaceIds: [...pinnedPlaceIds],
    places: candidates.map((candidate) => {
      const place = memo.places.find((described) => described.placeId === candidate.placeId);
      return {
        placeId: candidate.placeId,
        name: place.name,
        category: place.category,
        indoorOutdoor: place.indoorOutdoor,
        typicalDurationMin: place.typicalDurationMin,
        openings: place.openings ?? [],
        openingHoursNote: place.openingHoursNote,
        frame: { date: candidate.date, partOfDay: candidate.partOfDay },
        menu: menuFor(memo.menus, candidate.placeId)
      };
    }),
    travel,
    weather: forecast
  };
}

export function schedulePrompt(input) {
  return { system: SCHEDULE_SYSTEM, prompt: render('Build the schedule.', input), schema: SCHEDULE_SCHEMA, input };
}

export function repairPrompt(input, { stops, issues, spending }) {
  const withDraft = { ...input, stops, issues, spending };
  return { system: REPAIR_SYSTEM, prompt: render('Repair the schedule in "stops" so that none of the "issues" remain.', withDraft), schema: SCHEDULE_SCHEMA, input: withDraft };
}
