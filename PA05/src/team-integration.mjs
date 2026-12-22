import { fileURLToPath } from 'node:url';
import { createAgentService, PLAN_QUOTA } from './agent-service.mjs';
import { createModel, keyVariable } from './model-factory.mjs';
import { loadHoChiMinhWeather } from './open-meteo.mjs';
import { loadProfiles } from './profiles.mjs';
import { formatVietnamInstant } from './vn-time.mjs';
import { createWeatherFeed, readWeatherFile } from './weather-feed.mjs';

// The deployment's agent integration: set PA3_INTEGRATION_MODULE to this file.
// The server calls createIntegration with its own stores (src/server.mjs).
//
// Environment, server side only (never in the browser bundle):
//   GEMINI_API_KEY     the model key (or ANTHROPIC_API_KEY with ATP_PROVIDER=anthropic); required
//   ATP_PROVIDER       gemini | anthropic; see src/model-factory.mjs
//   ATP_MODEL          the model id; default gemini-2.5-flash (claude-opus-5-5 for anthropic)
//   PA3_WEATHER_FILE   a fixed forecast file instead of the live Open-Meteo
//                      forecast, for a repeatable demonstration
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
export function eventLogger(events) {
  return ({ planId, kind, ...entry }) => {
    events.emit(eventNames[kind] ?? `agent.${kind}`, { ...entry, id: planId, level: levelOf({ kind, ...entry }) });
  };
}

// The longest start-up waits for the first live forecast. After that the
// server starts with no forecast (every hour unknown to the rain rule), and
// the feed keeps loading in the background.
export const WEATHER_WAIT_MS = 10_000;

export async function createIntegration({ data, groups, drafts, profiles: givenProfiles, runs, events, env = process.env, model, fetchWeather = loadHoChiMinhWeather, log = events ? eventLogger(events) : defaultLog, now = () => Date.now(), weatherWaitMs = WEATHER_WAIT_MS }) {
  if (!model && !env[keyVariable(env)] && !(keyVariable(env) === 'GEMINI_API_KEY' && env.GOOGLE_API_KEY)) throw new Error(`${keyVariable(env)} is required for the planning agent.`);
  const profiles = givenProfiles ?? await loadProfiles(profilesFile, { data });

  let weather;
  if (env.PA3_WEATHER_FILE) {
    const fixed = await readWeatherFile(env.PA3_WEATHER_FILE);
    weather = () => fixed;
  } else {
    // Open-Meteo's forecast starts today, so a usable one covers this hour.
    const currentHour = () => formatVietnamInstant(Math.floor(now() / 3_600_000) * 3_600_000);
    const feed = createWeatherFeed({ load: () => fetchWeather(), isUsable: (table) => table.rainProbabilityAt(currentHour()) !== null, now });
    let timer;
    const waited = new Promise((resolve) => { timer = setTimeout(resolve, weatherWaitMs); });
    await Promise.race([feed.start(), waited]);
    clearTimeout(timer);
    weather = feed.current;
  }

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
    log,
    now,
    today: () => formatVietnamInstant(now()).slice(0, 10)
  });
  return {
    handle: service.handle,
    buildSchedule: service.buildSchedule,
    validateForSave: service.validateForSave
  };
}
