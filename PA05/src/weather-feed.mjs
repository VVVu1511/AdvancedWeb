import { readFile } from 'node:fs/promises';
import { weatherFromEval } from './eval-format.mjs';
import { createWeatherTable } from './weather.mjs';

// The forecast the server plans and saves with (contract C9).
//
// createWeatherFeed keeps the last forecast it loaded and answers at once.
// When the forecast is older than ttlMs, the next read starts one refresh in
// the background. A failed refresh, or a forecast that isUsable refuses (an
// empty table from a failed download), keeps the last good forecast. The rain rule
// treats an hour without a forecast as unknown, never as dry or rainy.

export function createWeatherFeed({ load, isUsable = () => true, ttlMs = 60 * 60_000, now = () => Date.now() }) {
  if (typeof load !== 'function') throw new TypeError('A forecast loader is required.');
  let table = createWeatherTable([]);
  let loadedAt = -Infinity;
  let refreshing = null;

  function refresh() {
    if (!refreshing) {
      refreshing = Promise.resolve()
        .then(load)
        .then((next) => {
          if (next && (loadedAt === -Infinity || isUsable(next))) table = next;
          loadedAt = now();
        }, () => {
          loadedAt = now();
        })
        .finally(() => { refreshing = null; });
    }
    return refreshing;
  }

  return Object.freeze({
    start: refresh,
    current() {
      if (now() - loadedAt >= ttlMs) refresh();
      return table;
    },
    settled: () => refreshing ?? Promise.resolve()
  });
}

// A fixed forecast file in the eval's format, { days: { date: { holiday, rain: [24 percents] } } },
// as in travel-eval/dev-set/weather.json and evals/team/weather.json. Every day is kept.
export async function readWeatherFile(path) {
  return weatherFromEval(JSON.parse(await readFile(path, 'utf8')));
}
