// The trip request form (POST /plans, docs/contracts.md C11). It sends the
// trip only. The server takes the user from the session and the caps from the
// group, so the form never sends an owner, a member or a cap.

export const FORM_INTERESTS = Object.freeze([
  'history', 'culture', 'art', 'architecture', 'religion', 'nature', 'photography', 'food', 'street_food',
  'cafe', 'nightlife', 'shopping', 'entertainment', 'local_life', 'family', 'music', 'view'
]);

const MAX_DAYS = 3;
const interestSet = new Set(FORM_INTERESTS);

function parseDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '');
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}

export function tripDates(startDate, days) {
  const first = parseDate(startDate);
  if (!first) return [];
  return Array.from({ length: days }, (_, index) => new Date(first.valueOf() + index * 86_400_000).toISOString().slice(0, 10));
}

const minutes = (clock) => {
  const match = /^(\d{2}):(\d{2})$/.exec(clock ?? '');
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

// fields: { startDate, days, dayStart, dayEnd, startPlaceId, interests: [string], party, groupId, budgetVnd }
// as strings from the form. Returns { ok: true, body } or { ok: false, error }.
export function buildPlanRequest(fields) {
  const fail = (error) => ({ ok: false, error });
  if (!parseDate(fields.startDate)) return fail('Choose the first day of the trip.');
  const days = Number(fields.days);
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) return fail(`A trip lasts 1 to ${MAX_DAYS} days.`);
  const start = minutes(fields.dayStart);
  const end = minutes(fields.dayEnd);
  if (start === null || end === null || end <= start) return fail('Each day must end after it starts.');
  const interests = [...new Set(fields.interests ?? [])];
  if (!interests.every((interest) => interestSet.has(interest))) return fail('Choose interests from the list.');
  if (fields.party !== 'group' && fields.party !== 'solo') return fail('Choose a group trip or a solo trip.');

  const request = { dates: tripDates(fields.startDate, days), dayStart: fields.dayStart, dayEnd: fields.dayEnd };
  const startPlaceId = String(fields.startPlaceId ?? '').trim();
  if (startPlaceId) request.start = { placeId: startPlaceId };
  if (interests.length) request.interests = interests;
  if (fields.party === 'group') {
    // A member of more than one group names the trip's group (C11's 409).
    const groupId = String(fields.groupId ?? '').trim();
    return { ok: true, body: { party: 'group', ...(groupId ? { groupId } : {}), request } };
  }

  const text = String(fields.budgetVnd ?? '').trim();
  const budgetVnd = /^\d+$/.test(text) ? Number(text) : NaN;
  if (!Number.isSafeInteger(budgetVnd)) return fail('Enter your budget as a whole number of VND.');
  return { ok: true, body: { party: 'solo', budgetVnd, request } };
}
