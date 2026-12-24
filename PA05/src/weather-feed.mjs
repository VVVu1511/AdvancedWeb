import { readFile } from 'node:fs/promises';
import { weatherFromEval } from './eval-format.mjs';
import { createWeatherTable } from './weather.mjs';

// The forecast the server plans and saves with (contract C9).
//
// createWeatherFeed keeps the last forecast it loaded and answers at once.
// When the forecast is older than ttlMs, the next read starts one refresh in
// the background. A failed refresh, or a forecast that isUsable refuses (an
// empty table from a failed download), keeps the last good forecast and is
// tried again after five minutes. The rain rule
// treats an hour without a forecast as unknown, never as dry or rainy.

const RETRY_MS = 5 * 60_000;

export function createWeatherFeed({ load, isUsable = () => true, ttlMs = 60 * 60_000, now = () => Date.now() }) {
  if (typeof load !== 'function') throw new TypeError('A forecast loader is required.');
  let table = createWeatherTable([]);
  let first = true;
  let nextLoadAt = -Infinity;
  let refreshing = null;

  function refresh() {
    if (!refreshing) {
      refreshing = Promise.resolve()
        .then(load)
        .then((next) => {
          const usable = Boolean(next) && isUsable(next);
          if (next && (first || usable)) table = next;
          return usable;
        })
        .catch(() => false)
        .then((usable) => {
          first = false;
          nextLoadAt = now() + (usable ? ttlMs : Math.min(ttlMs, RETRY_MS));
        })
        .finally(() => { refreshing = null; });
    }
    return refreshing;
  }

  return Object.freeze({
    start: refresh,
    current() {
      if (now() >= nextLoadAt) refresh();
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
