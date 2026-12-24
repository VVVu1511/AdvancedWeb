import { fileURLToPath } from 'node:url';
import { createAgentService, PLAN_QUOTA } from './agent-service.mjs';
import { createModel, keyVariable } from './model-factory.mjs';
import { loadHoChiMinhWeather } from './open-meteo.mjs';
import { createAlert, readSlo } from './slo-alert.mjs';
import { loadProfiles } from './profiles.mjs';
import { formatVietnamInstant } from './vn-time.mjs';
import { createWeatherFeed, readWeatherFile } from './weather-feed.mjs';

// The deployment's agent integration: set PA3_INTEGRATION_MODULE to this file.
// The server calls createIntegration with its own stores (src/server.mjs).
//
// Environment, server side only (never in the browser bundle):
//   GEMINI_API_KEY     the model key (or ANTHROPIC_API_KEY with ATP_PROVIDER=anthropic); required
//   ATP_PROVIDER       gemini | anthropic; see src/model-factory.mjs
//   ATP_MODEL          the model id; default gemini-3.5-flash-lite (claude-opus-5-5 for anthropic)
//   PA3_WEATHER_FILE   a fixed forecast file instead of the live Open-Meteo
//                      forecast, for a repeatable demonstration. Once its
//                      last hour has passed the live forecast takes over
//   ATP_SAMPLE_RAIN_DATE  a date (YYYY-MM-DD) with a sample rainy afternoon
//   ATP_SLO_SECONDS, ATP_ALERT_WEBHOOK  see src/slo-alert.mjs
//   ATP_PLAN_QUOTA     plans one account may start, as "<per hour>,<per day>";
//                      default 5,20

const profilesFile = fileURLToPath(new URL('../data/profiles.json', import.meta.url));

export function readPlanQuota(value) {
  if (!value) return PLAN_QUOTA;
  const match = /^([1-9]\d{0,3}),([1-9]\d{0,3})$/.exec(value);
  if (!match) throw new Error('ATP_PLAN_QUOTA must be "<per hour>,<per day>", for example 5,20.');
  return PLAN_QUOTA.map((window, index) => ({ ...window, max: Number(match[index + 1]) }));
}

function defaultLog(entry) {
  process.stdout.write(`${JSON.stringify({ agent: entry })}\n`);
}

// The agent's lines in the event log, by plan id (docs/pa5-contracts.md, E1).
const eventNames = { validator: 'validator.final' };
function levelOf({ kind, error, outcome, ok }) {
  if (error || outcome === 'error') return 'error';
  return outcome === 'limit' || kind === 'model-retry' || ok === false ? 'warn' : 'info';
}
export function eventLogger(events, alert = null) {
  return ({ planId, kind, ...entry }) => {
    events.emit(eventNames[kind] ?? `agent.${kind}`, { ...entry, id: planId, level: levelOf({ kind, ...entry }) });
    // Not awaited: a slow webhook must not hold up the plan.
    if (kind === 'finished') alert?.check(planId).catch((error) => events.emit('server.error', { id: planId, level: 'error', path: 'alert', error: error.message }));
  };
}

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

// The longest start-up waits for the first live forecast. After that the
// server starts with no forecast (every hour unknown to the rain rule), and
// the feed keeps loading in the background.
export const WEATHER_WAIT_MS = 10_000;

export async function createIntegration({ data, groups, drafts, profiles: givenProfiles, runs, events, env = process.env, model, fetchWeather = loadHoChiMinhWeather, log, fetchAlert = fetch, now = () => Date.now(), weatherWaitMs = WEATHER_WAIT_MS }) {
  if (!model && !env[keyVariable(env)] && !(keyVariable(env) === 'GEMINI_API_KEY' && env.GOOGLE_API_KEY)) throw new Error(`${keyVariable(env)} is required for the planning agent.`);
  const sampleRainDate = env.ATP_SAMPLE_RAIN_DATE || null;
  if (sampleRainDate && (!datePattern.test(sampleRainDate) || new Date(`${sampleRainDate}T00:00:00Z`).toJSON()?.slice(0, 10) !== sampleRainDate)) throw new Error('ATP_SAMPLE_RAIN_DATE must be a YYYY-MM-DD date.');
  const write = log ?? (events ? eventLogger(events, createAlert({ events, slo: readSlo(env), webhook: env.ATP_ALERT_WEBHOOK || null, fetchImpl: fetchAlert, now })) : defaultLog);
  const profiles = givenProfiles ?? await loadProfiles(profilesFile, { data });

  // Open-Meteo's forecast starts today, so a usable one covers this hour.
  const currentHour = () => formatVietnamInstant(Math.floor(now() / 3_600_000) * 3_600_000);
  const feed = createWeatherFeed({ load: () => fetchWeather({ sampleRainDate }), isUsable: (table) => table.rainProbabilityAt(currentHour()) !== null, now });
  const fixed = env.PA3_WEATHER_FILE ? await readWeatherFile(env.PA3_WEATHER_FILE) : null;
  // A fixed file that is over says nothing about any trip still to come.
  const useFixed = () => fixed !== null && fixed.coversUntil > now();
  if (!useFixed()) {
    let timer;
    const waited = new Promise((resolve) => { timer = setTimeout(resolve, weatherWaitMs); });
    await Promise.race([feed.start(), waited]);
    clearTimeout(timer);
  }
  const weather = () => (useFixed() ? fixed : feed.current());

  const service = createAgentService({
    data,
    groups,
    drafts,
    profiles,
    runs,
    model: model ?? createModel({ env }),
    weather,
    planQuota: readPlanQuota(env.ATP_PLAN_QUOTA),
    scoreFallback: true,
    log: write,
    now,
    today: () => formatVietnamInstant(now()).slice(0, 10)
  });
  return {
    handle: service.handle,
    buildSchedule: service.buildSchedule,
    validateForSave: service.validateForSave
  };
}
