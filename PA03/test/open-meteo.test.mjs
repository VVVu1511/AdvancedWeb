import assert from 'node:assert/strict';
import test from 'node:test';
import { loadHoChiMinhWeather, weatherTableFromOpenMeteo } from '../src/open-meteo.mjs';
test('Open-Meteo percentages become weather-table fractions', () => assert.equal(weatherTableFromOpenMeteo({ hourly: { time: ['2026-12-11T09:00'], precipitation_probability: [90] } }).rainProbabilityAt('2026-12-11T09:15:00+07:00'), 0.9));
test('a failed weather fetch returns an empty, safe table', async () => assert.equal((await loadHoChiMinhWeather({ fetchImpl: async () => { throw new Error('offline'); } })).rainProbabilityAt('2026-12-11T09:00:00+07:00'), null));
