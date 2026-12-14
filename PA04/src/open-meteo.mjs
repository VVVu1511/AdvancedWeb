import { createWeatherTable } from './weather.mjs';

export const VIETNAM_HOLIDAYS_2026 = Object.freeze([
  { date: '2026-01-01', name: 'New Year Day' }, { date: '2026-02-16', name: 'Lunar New Year holiday' },
  { date: '2026-02-17', name: 'Lunar New Year' }, { date: '2026-02-18', name: 'Lunar New Year holiday' },
  { date: '2026-04-26', name: 'Hung Kings Commemoration Day' }, { date: '2026-04-30', name: 'Reunification Day' },
  { date: '2026-05-01', name: 'International Labour Day' }, { date: '2026-09-02', name: 'National Day' }
]);

export function weatherTableFromOpenMeteo(payload, { holidays = VIETNAM_HOLIDAYS_2026 } = {}) {
  const hourly = payload?.hourly;
  if (!Array.isArray(hourly?.time) || !Array.isArray(hourly?.precipitation_probability) || hourly.time.length !== hourly.precipitation_probability.length) throw new TypeError('Open-Meteo hourly time and precipitation_probability arrays are required.');
  return createWeatherTable(hourly.time.map((hour, index) => ({ hour: /(?:Z|[+-]\d\d:\d\d)$/.test(hour) ? hour : `${hour}:00+07:00`, rainProbability: hourly.precipitation_probability[index] / 100 })), { holidays });
}

export async function loadHoChiMinhWeather({ fetchImpl = fetch, url = 'https://api.open-meteo.com/v1/forecast?latitude=10.8231&longitude=106.6297&hourly=precipitation_probability&timezone=Asia%2FHo_Chi_Minh' } = {}) {
  try { const response = await fetchImpl(url); if (!response.ok) return createWeatherTable([], { holidays: VIETNAM_HOLIDAYS_2026 }); return weatherTableFromOpenMeteo(await response.json()); }
  catch { return createWeatherTable([], { holidays: VIETNAM_HOLIDAYS_2026 }); }
}
