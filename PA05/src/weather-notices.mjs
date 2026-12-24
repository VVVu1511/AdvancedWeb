import { inForecast, instantOf } from './eval-format.mjs';
import { isRainy } from './weather.mjs';

// What the group should know about the days of a trip (docs/pa5-contracts.md,
// E7): public holidays, hours when rain keeps outdoor stops away, hours the
// forecast does not tell, a day left empty and a trip that has begun.

// On a public holiday roads and queues are longer, so the agent leaves this
// much more time before each ride (src/agent.mjs).
export const HOLIDAY_BUFFER_MIN = 15;

const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (date) => `${Number(date.slice(8, 10))} ${months[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
const clock = (hour) => `${String(hour).padStart(2, '0')}:00`;

// [9, 10, 13] → '09:00 to 11:00 and 13:00 to 14:00'
function periods(hours) {
  const ranges = [];
  for (const hour of hours) {
    if (ranges.at(-1)?.to === hour) ranges.at(-1).to = hour + 1;
    else ranges.push({ from: hour, to: hour + 1 });
  }
  return ranges.map(({ from, to }) => `${clock(from)} to ${clock(to)}`).join(' and ');
}

export function weatherNotices(request, weather) {
  if (!weather) return [];
  const first = Number(request.dayStart.slice(0, 2));
  const last = Math.ceil(Number(request.dayEnd.slice(0, 2)) + Number(request.dayEnd.slice(3, 5)) / 60);
  return request.dates.flatMap((date) => {
    const notices = [];
    const holiday = weather.holidayName(date);
    if (holiday) notices.push(`${longDate(date)} is a public holiday (${holiday}). The agent leaves ${HOLIDAY_BUFFER_MIN} more minutes before each ride. Places may keep other hours that day, so check before you go.`);
    // Beyond the forecast window the agent does not plan around rain.
    if (request.asOf && !inForecast(request.asOf, date)) return notices;
    const wet = [];
    const unknown = [];
    for (let hour = first; hour < last; hour += 1) {
      const probability = weather.rainProbabilityAt(instantOf(date, clock(hour)));
      if (probability === null) unknown.push(hour);
      else if (isRainy(probability)) wet.push(hour);
    }
    if (unknown.length) notices.push(`There is no rain forecast for ${longDate(date)} from ${periods(unknown)}, so outdoor stops in those hours are not checked for rain.`);
    if (wet.length) notices.push(`Rain is likely on ${longDate(date)} from ${periods(wet)}${weather.sampleRainDate === date ? ' (a sample forecast, not a real one)' : ''}. Outdoor stops are kept out of those hours.`);
    return notices;
  });
}

// clockNow: the local Vietnam time, 'YYYY-MM-DDTHH:MM…'.
export function startedNotices(request, clockNow) {
  const [today, time] = [clockNow.slice(0, 10), clockNow.slice(11, 16)];
  return request.dates.includes(today) && request.dayStart < time
    ? [`It is already ${time} today, and this trip starts today at ${request.dayStart}. Stops before now cannot be visited: move them, or plan with later hours or another day.`]
    : [];
}

// The agent can leave a day empty when nothing it may use fits there. Save
// refuses such a plan, so the user reads it before that.
export function emptyDayNotices(request, stops) {
  return request.dates.filter((date) => !stops.some((stop) => stop.startAt.startsWith(date)))
    .map((date) => `The agent could not fit a stop on ${longDate(date)}. A plan is saved only with a stop on every day: add one there yourself, or start again and keep more places, pin fewer or widen the hours.`);
}
