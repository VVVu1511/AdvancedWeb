// The prompt and output schema of the agent's model task (docs/agent.md).
// The agent is the brief's fallback (section 5): the model scores the
// candidates and frames the day; code places the times. Everything the model
// reads comes from the trip request and tool results: members by label with
// their interests, and checked places. No user id, name, email or group id is
// ever put in a prompt.
//
// The output schema uses only what structured outputs accept (types, enum,
// required, additionalProperties: false). Ranges, counts and dates are
// checked in code, in agent.mjs, never trusted.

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

const SCORE_SYSTEM = [
  'You help a group plan a trip in Ho Chi Minh City.',
  'You know only the trip data you are given. It comes from the trip request and the backend tools: members by label with their interests and places already visited, and checked places with their opening periods on each trip date.',
  'For each place you propose, give every member a score from 0 to 10 for how well the place fits that member, in member order, and one sentence of reasoning that uses only facts from the data.',
  'Propose 8 to 12 places, or every place if there are fewer than 8. Give each one a trip date listed in its openings and a part of the day (morning, afternoon or evening) when it is open, so the proposals form a frame for each day. Spread the places over all trip dates.',
  'Prefer places no member has visited yet. Do not add up prices or estimate spending: the backend does that, and it also places the times.'
].join(' ');

function render(intro, input, errors) {
  const retry = errors?.length ? `\n\nYour previous answer was refused for these reasons. Correct them:\n- ${errors.join('\n- ')}` : '';
  return `${intro}${retry}\n\nTrip data (JSON):\n${JSON.stringify(input)}`;
}

export function scoreInput({ request, members, places }) {
  return {
    trip: { dates: [...request.dates], dayStart: request.dayStart, dayEnd: request.dayEnd, interests: [...(request.interests ?? [])] },
    members: members.map(({ member, interests, visitedPlaceIds }) => ({ member, interests: [...interests], visitedPlaceIds: [...visitedPlaceIds] })),
    places: places.map((place) => ({
      placeId: place.placeId,
      name: place.name,
      nameEn: place.nameEn,
      category: place.category,
      district: place.district,
      description: place.description,
      setting: place.setting,
      priceLevel: place.priceLevel,
      typicalDurationMin: place.typicalDurationMin,
      interests: place.interests,
      openings: place.openings,
      openingHoursNote: place.openingHoursNote
    }))
  };
}

export function scorePrompt(input, errors) {
  return { system: SCORE_SYSTEM, prompt: render('Score the places and propose the frame of the trip.', input, errors), schema: SCORE_SCHEMA, input };
}
