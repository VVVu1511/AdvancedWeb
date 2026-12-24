import { createWeatherTable } from './weather.mjs';

// The live forecast and the public holidays (contract C9).
//
// Open-Meteo's default forecast is seven days from today. The agent's forecast
// window is the same seven days (eval-format.mjs, from the brief), so the
// agent and the validator judge the same hours. A longer download would make
// the validator refuse rain that the agent never looked at.

export const VIETNAM_HOLIDAYS = Object.freeze([
  { date: '2026-01-01', name: "New Year's Day" }, { date: '2026-02-16', name: 'Lunar New Year holiday' },
  { date: '2026-02-17', name: 'Lunar New Year' }, { date: '2026-02-18', name: 'Lunar New Year holiday' },
  { date: '2026-04-26', name: 'Hung Kings Commemoration Day' }, { date: '2026-04-30', name: 'Reunification Day' },
  { date: '2026-05-01', name: 'International Labour Day' }, { date: '2026-09-02', name: 'National Day' },
  { date: '2027-01-01', name: "New Year's Day" }, { date: '2027-02-06', name: 'Lunar New Year' },
  { date: '2027-04-16', name: 'Hung Kings Commemoration Day' }, { date: '2027-04-30', name: 'Reunification Day' },
  { date: '2027-05-01', name: 'International Labour Day' }, { date: '2027-09-02', name: 'National Day' }
]);

// A rainy afternoon that is always there to try: December is dry in Ho Chi
// Minh City. On the date in ATP_SAMPLE_RAIN_DATE the hours 12:00 to 18:59 are
// a sample of 90%, whatever the live forecast says. The table names the date,
// so every notice about it says that it is a sample.
const SAMPLE_HOURS = [12, 13, 14, 15, 16, 17, 18];
const SAMPLE_PROBABILITY = 0.9;

function withSample(entries, sampleRainDate) {
  if (!sampleRainDate) return entries;
  const sample = SAMPLE_HOURS.map((hour) => ({ hour: `${sampleRainDate}T${hour}:00:00+07:00`, rainProbability: SAMPLE_PROBABILITY }));
  const replaced = new Set(sample.map((entry) => Date.parse(entry.hour)));
  return [...entries.filter((entry) => !replaced.has(Date.parse(entry.hour))), ...sample];
}

export function weatherTableFromOpenMeteo(payload, { holidays = VIETNAM_HOLIDAYS, sampleRainDate = null } = {}) {
  const hourly = payload?.hourly;
  if (!Array.isArray(hourly?.time) || !Array.isArray(hourly?.precipitation_probability) || hourly.time.length !== hourly.precipitation_probability.length) throw new TypeError('Open-Meteo hourly time and precipitation_probability arrays are required.');
  // Open-Meteo sends null for an hour it cannot forecast: that hour stays
  // unknown, never 0%.
  const entries = hourly.time.flatMap((hour, index) => {
    const percent = hourly.precipitation_probability[index];
    return percent === null ? [] : [{ hour: /(?:Z|[+-]\d\d:\d\d)$/.test(hour) ? hour : `${hour}:00+07:00`, rainProbability: percent / 100 }];
  });
  return createWeatherTable(withSample(entries, sampleRainDate), { holidays, sampleRainDate });
}

export async function loadHoChiMinhWeather({ fetchImpl = fetch, sampleRainDate = null, timeoutMs = 10_000, url = 'https://api.open-meteo.com/v1/forecast?latitude=10.8231&longitude=106.6297&hourly=precipitation_probability&timezone=Asia%2FHo_Chi_Minh' } = {}) {
  const unknown = () => createWeatherTable(withSample([], sampleRainDate), { holidays: VIETNAM_HOLIDAYS, sampleRainDate });
  try {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    return response.ok ? weatherTableFromOpenMeteo(await response.json(), { sampleRainDate }) : unknown();
  } catch {
    return unknown();
  }
}
