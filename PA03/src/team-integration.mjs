import { fileURLToPath } from 'node:url';
import { createAgentService } from './agent-service.mjs';
import { createClaudeModel } from './claude-model.mjs';
import { loadHoChiMinhWeather } from './open-meteo.mjs';
import { loadProfiles } from './profiles.mjs';
import { formatVietnamInstant } from './vn-time.mjs';
import { createWeatherFeed, readWeatherFile } from './weather-feed.mjs';

// The deployment's agent integration: set PA3_INTEGRATION_MODULE to this file.
// The server calls createIntegration with its own stores (src/server.mjs).
//
// Environment, server side only (never in the browser bundle):
//   ANTHROPIC_API_KEY  the model key; required
//   ATP_MODEL          the model id; default claude-opus-5-5 (docs/agent.md)
//   PA3_WEATHER_FILE   a fixed forecast file instead of the live Open-Meteo
//                      forecast, for a repeatable demonstration

const profilesFile = fileURLToPath(new URL('../data/profiles.json', import.meta.url));

function defaultLog(entry) {
  process.stdout.write(`${JSON.stringify({ agent: entry })}\n`);
}

export async function createIntegration({ data, groups, drafts, env = process.env, model, fetchWeather = loadHoChiMinhWeather, log = defaultLog, now = () => Date.now() }) {
  if (!model && !env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is required for the planning agent.');
  const profiles = await loadProfiles(profilesFile, { data });

  let weather;
  if (env.PA3_WEATHER_FILE) {
    const fixed = await readWeatherFile(env.PA3_WEATHER_FILE);
    weather = () => fixed;
  } else {
    // Open-Meteo's forecast starts today, so a usable one covers this hour.
    const currentHour = () => formatVietnamInstant(Math.floor(now() / 3_600_000) * 3_600_000);
    const feed = createWeatherFeed({ load: () => fetchWeather(), isUsable: (table) => table.rainProbabilityAt(currentHour()) !== null, now });
    await feed.start();
    weather = feed.current;
  }

  const service = createAgentService({
    data,
    groups,
    drafts,
    profiles,
    model: model ?? createClaudeModel({ model: env.ATP_MODEL || undefined }),
    weather,
    log
  });
  return {
    handle: service.handle,
    buildSchedule: service.buildSchedule,
    validateForSave: service.validateForSave
  };
}
