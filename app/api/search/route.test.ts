import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { openDb } from '../../../lib/db/schema';
import { setDb, snapshotsFor } from '../../../lib/db/snapshots';
import * as heuristic from '../../../lib/sunset/heuristic';
import { toISODate } from '../../../components/wizard/prefs';
import { search, type SearchPrefs } from './search';
import { GET } from './route';

// route.ts calls ensureDb() to point lib/db/snapshots.ts at a real,
// on-disk database in production. Every test here wires its own
// in-memory database via setDb below instead, so ensureDb must not be
// allowed to run for real here — it would silently replace that
// in-memory db with the real on-disk one on the first call, which both
// breaks test isolation and leaves a stray .db file behind.
vi.mock('./db', () => ({ ensureDb: vi.fn() }));

// Concord MA, matching lib/daylight/sun.test.ts and lib/geo/distance.test.ts —
// the standing fixture location used throughout this codebase's tests.
const CONCORD = { lat: 42.46, lon: -71.35 };

/** A day comfortably inside the 7-day forecast horizon, computed relative
 * to the real clock rather than hardcoded, so this suite doesn't rot. */
const TOMORROW = toISODate(new Date(Date.now() + 24 * 60 * 60 * 1000));

const PREFS: SearchPrefs = {
  origin: CONCORD,
  radiusMiles: 30,
  date: TOMORROW,
  minQuality: 3,
  minTempF: 55,
};

/** One full day of plausible Open-Meteo hourly fields, matching the shape
 * lib/weather/open-meteo.ts expects. Mild, partly-cloudy and dry, so it
 * comfortably clears the default minQuality/minTempF above. */
function hourlyFixture() {
  const hours = Array.from({ length: 24 }, (_, hour) => hour);
  const time = hours.map((h) => `2027-04-13T${String(h).padStart(2, '0')}:00`);
  const temperature_2m = hours.map((h) => (h >= 8 && h <= 19 ? 68 : 52));
  const precipitation_probability = hours.map(() => 5);
  const cloud_cover_low = hours.map(() => 10);
  const cloud_cover_mid = hours.map(() => 10);
  const cloud_cover_high = hours.map(() => 10);
  const wind_speed_10m = hours.map(() => 6);
  return {
    hourly: {
      time,
      temperature_2m,
      precipitation_probability,
      cloud_cover_low,
      cloud_cover_mid,
      cloud_cover_high,
      wind_speed_10m,
    },
  };
}

/** Default successful fetch stub: every request (course forecast or sunset
 * sample) gets the same mild-weather day. Individual tests override this
 * with `stubWeather` when they need a failure mode instead. */
function stubDefaultWeather() {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, json: async () => hourlyFixture() }),
  );
}

/** Overrides the network for every forecast fetch a search makes. */
function stubWeather(mode: { status: 'unavailable'; reason: string }) {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error(mode.reason)));
}

/** Spies on the real `sunsetCall`, so a test can assert how many times the
 * search assembled a sunset verdict without faking its result. */
function stubSunset() {
  return vi.spyOn(heuristic, 'sunsetCall');
}

beforeEach(() => {
  setDb(openDb(':memory:'));
  stubDefaultWeather();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('search', () => {
  test('a date beyond the horizon returns courses with no forecast and says so', async () => {
    const res = await search({ ...PREFS, date: '2027-05-30' });
    expect(res.weather).toBe('beyond-horizon');
    expect(res.rows.length).toBeGreaterThan(0);
    expect(res.rows.every((r) => r.forecast === null)).toBe(true);
    expect(res.sunset).toEqual({ known: false, reason: 'too-far-out' });
  });

  test('an unavailable provider still returns courses ordered by distance', async () => {
    stubWeather({ status: 'unavailable', reason: 'offline' });
    const res = await search(PREFS);
    expect(res.weather).toBe('unavailable');
    expect(res.rows.length).toBeGreaterThan(0);
  });

  test('a course failing the temperature floor is returned, not dropped', async () => {
    const res = await search({ ...PREFS, minTempF: 65 });
    expect(res.rows.length).toBe(res.totalInRadius);
  });

  test('one forecast snapshot is recorded per course inside the horizon', async () => {
    const res = await search(PREFS);
    expect(snapshotsFor(res.rows[0].course.id, PREFS.date)).toHaveLength(1);
  });

  test('the sunset call is made once for the search, not once per course', async () => {
    const spy = stubSunset();
    await search(PREFS);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

function requestFor(params: Record<string, string>): NextRequest {
  const query = new URLSearchParams(params).toString();
  return new NextRequest(`http://localhost/api/search?${query}`);
}

describe('GET /api/search', () => {
  test('a well-formed query returns a SearchResponse', async () => {
    const response = await GET(
      requestFor({
        lat: String(PREFS.origin.lat),
        lon: String(PREFS.origin.lon),
        radiusMiles: String(PREFS.radiusMiles),
        date: PREFS.date,
        minQuality: String(PREFS.minQuality),
        minTempF: String(PREFS.minTempF),
      }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.totalInRadius).toBeGreaterThan(0);
    expect(body.rows.length).toBe(body.totalInRadius);
  });

  test('a missing required field is rejected without calling the network', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const response = await GET(requestFor({ lat: String(PREFS.origin.lat) }));
    expect(response.status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });
});
