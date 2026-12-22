import { describe, test, expect, vi, afterEach } from 'vitest';
import { fetchDayForecast } from './open-meteo';

// Concord MA, matching lib/daylight/sun.test.ts and lib/geo/distance.test.ts.
const CONCORD = { lat: 42.46, lon: -71.35 };

const TODAY = new Date('2027-04-13T09:00:00-04:00');

// Captured live from https://api.open-meteo.com/v1/forecast on 2026-12-22
// for Concord, MA (latitude=42.46&longitude=-71.35&hourly=temperature_2m,
// precipitation_probability,cloud_cover_low,cloud_cover_mid,cloud_cover_high,
// wind_speed_10m&temperature_unit=fahrenheit&wind_speed_unit=mph&
// timezone=America%2FNew_York), trimmed to the first 24 hourly entries (one
// calendar day) to match what a single-day request returns.
const SAMPLE_OPEN_METEO = {
  latitude: 42.459232,
  longitude: -71.366325,
  generationtime_ms: 0.164031982421875,
  utc_offset_seconds: -18000,
  timezone: 'America/New_York',
  timezone_abbreviation: 'GMT-5',
  elevation: 45.0,
  hourly_units: {
    time: 'iso8601',
    temperature_2m: '°F',
    precipitation_probability: '%',
    cloud_cover_low: '%',
    cloud_cover_mid: '%',
    cloud_cover_high: '%',
    wind_speed_10m: 'mp/h',
  },
  hourly: {
    time: [
      '2026-12-22T00:00', '2026-12-22T01:00', '2026-12-22T02:00', '2026-12-22T03:00',
      '2026-12-22T04:00', '2026-12-22T05:00', '2026-12-22T06:00', '2026-12-22T07:00',
      '2026-12-22T08:00', '2026-12-22T09:00', '2026-12-22T10:00', '2026-12-22T11:00',
      '2026-12-22T12:00', '2026-12-22T13:00', '2026-12-22T14:00', '2026-12-22T15:00',
      '2026-12-22T16:00', '2026-12-22T17:00', '2026-12-22T18:00', '2026-12-22T19:00',
      '2026-12-22T20:00', '2026-12-22T21:00', '2026-12-22T22:00', '2026-12-22T23:00',
    ],
    temperature_2m: [
      33.8, 31.7, 31.5, 31.4, 31.3, 31.3, 31.3, 31.3, 32.0, 36.3, 38.9, 40.4,
      41.7, 42.3, 42.3, 41.9, 39.4, 36.3, 33.1, 31.6, 31.2, 31.1, 31.0, 30.9,
    ],
    precipitation_probability: [
      0, 0, 1, 4, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 2, 1, 1, 1, 1,
    ],
    cloud_cover_low: [
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2,
    ],
    cloud_cover_mid: [
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 7, 100, 100, 100, 7, 0, 0, 0, 0, 0, 0, 0, 0,
    ],
    cloud_cover_high: [
      0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 5, 18, 17, 8, 0, 0, 0, 0, 87, 97, 56, 1, 2, 84,
    ],
    wind_speed_10m: [
      5.2, 4.6, 4.5, 4.7, 4.7, 4.3, 3.9, 4.2, 4.5, 6.9, 7.2, 7.7, 8.1, 6.9,
      5.9, 4.5, 2.9, 2.1, 4.9, 4.2, 4.0, 2.9, 0.7, 0.2,
    ],
  },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchDayForecast', () => {
  test('a date beyond the horizon short-circuits without calling the network', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const r = await fetchDayForecast(CONCORD, '2027-04-28', TODAY);
    expect(r.status).toBe('beyond-horizon');
    expect(spy).not.toHaveBeenCalled();
  });

  test('a provider failure reports unavailable rather than throwing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    const r = await fetchDayForecast(CONCORD, '2027-04-17', TODAY);
    expect(r.status).toBe('unavailable');
  });

  test('a non-200 response reports unavailable rather than throwing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 429 }));
    const r = await fetchDayForecast(CONCORD, '2027-04-17', TODAY);
    expect(r.status).toBe('unavailable');
  });

  test('a good response maps to 24 hours with Fahrenheit and the day high', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => SAMPLE_OPEN_METEO }));
    const r = await fetchDayForecast(CONCORD, '2027-04-17', TODAY);
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.forecast.hours).toHaveLength(24);
    expect(r.forecast.highF).toBe(Math.max(...r.forecast.hours.map(h => h.tempF)));
  });

  // Regression: Open-Meteo legitimately returns `null` in an hourly array
  // for an hour a variable is missing for — this is a real wire shape,
  // not malformed JSON, and the parser must not let a `null` slip through
  // into math that silently misreads it (see A6 in the fix-wave report).
  test('a null entry inside an hourly array is reported unavailable, not poisoned into the result', async () => {
    const malformed = {
      hourly: {
        ...SAMPLE_OPEN_METEO.hourly,
        // A rainy hour with no precip reading: null, not a number.
        precipitation_probability: [
          ...SAMPLE_OPEN_METEO.hourly.precipitation_probability.slice(0, 5),
          null,
          ...SAMPLE_OPEN_METEO.hourly.precipitation_probability.slice(6),
        ],
      },
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => malformed }));
    const r = await fetchDayForecast(CONCORD, '2027-04-17', TODAY);
    expect(r.status).toBe('unavailable');
  });

  test('a temperature array shorter than hourly.time is reported unavailable, not misaligned', async () => {
    const malformed = {
      hourly: {
        ...SAMPLE_OPEN_METEO.hourly,
        temperature_2m: SAMPLE_OPEN_METEO.hourly.temperature_2m.slice(0, 23),
      },
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => malformed }));
    const r = await fetchDayForecast(CONCORD, '2027-04-17', TODAY);
    expect(r.status).toBe('unavailable');
  });
});
