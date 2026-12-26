import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { openDb } from '../../../lib/db/schema';
import { setDb, snapshotsFor } from '../../../lib/db/snapshots';
import { hideCourse, setDb as setHiddenDb } from '../../../lib/courses/hidden';
import * as heuristic from '../../../lib/sunset/heuristic';
import { toISODate } from '../../../components/wizard/prefs';
import { search, type SearchPrefs } from './search';
import { GET } from './route';
import { MAX_POINTS_PER_REQUEST } from '../../../lib/weather/open-meteo';


// route.ts calls ensureDb() to point lib/db/snapshots.ts at a real,
// on-disk database in production. Every test here wires its own
// in-memory database via setDb below instead, so ensureDb must not be
// allowed to run for real here — it would silently replace that
// in-memory db with the real on-disk one on the first call, which both
// breaks test isolation and leaves a stray .db file behind.
vi.mock('../../../lib/db/connect', () => ({ ensureDb: vi.fn() }));

// Concord MA, matching lib/daylight/sun.test.ts and lib/geo/distance.test.ts —
// the standing fixture location used throughout this codebase's tests.
const CONCORD = { lat: 42.46, lon: -71.35 };

/** A day comfortably inside the 7-day forecast horizon, computed relative
 * to the real clock rather than hardcoded, so this suite doesn't rot. */
const FAR_DATE = toISODate(new Date(Date.now() + 40 * 86400000));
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
  const temperature_2m: number[] = hours.map((h) => (h >= 8 && h <= 19 ? 68 : 52));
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

/**
 * Default successful fetch stub, shaped the way Open-Meteo actually
 * answers: a one-coordinate request (the sunset's samples) gets a bare
 * object, a many-coordinate one (the course forecasts, now batched) gets
 * an array of that many. A stub that always returned the object shape
 * would make every batched search fail for a reason the real API never
 * produces.
 *
 * `highs` lets a test give each course a different day, which is how the
 * positional pairing is checked.
 */
function stubDefaultWeather(highs?: (i: number) => number) {
  const spy = vi.fn().mockImplementation(async (url: string) => {
    const params = new URL(url as string).searchParams;
    const count = (params.get('latitude') ?? '').split(',').filter(Boolean).length;
    const one = (i: number) => {
      const body = hourlyFixture();
      if (highs) body.hourly.temperature_2m = body.hourly.temperature_2m.map(() => highs(i));
      return body;
    };
    const body = count > 1 ? Array.from({ length: count }, (_, i) => one(i)) : one(0);
    return { ok: true, json: async () => body };
  });
  vi.stubGlobal('fetch', spy);
  return spy;
}

/** Every hour at a given wind speed, otherwise a mild clear day. */
function stubDefaultWeatherWithWind(windMph: number) {
  const spy = vi.fn().mockImplementation(async (url: string) => {
    const params = new URL(url as string).searchParams;
    const count = (params.get('latitude') ?? '').split(',').filter(Boolean).length;
    const one = () => {
      const body = hourlyFixture();
      body.hourly.wind_speed_10m = body.hourly.wind_speed_10m.map(() => windMph);
      return body;
    };
    const body = count > 1 ? Array.from({ length: count }, one) : one();
    return { ok: true, json: async () => body };
  });
  vi.stubGlobal('fetch', spy);
  return spy;
}

/** Calls that asked for several coordinates at once — the course
 *  forecasts, as distinct from the sunset's single-point samples. */
function batchedCalls(spy: { mock: { calls: unknown[][] } }): unknown[][] {
  return spy.mock.calls.filter(
    (c) => (new URL(c[0] as string).searchParams.get('latitude') ?? '').includes(','),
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
  const db = openDb(':memory:');
  setDb(db);
  setHiddenDb(db);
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

  // Regression (A1): a search made at 4pm for today must not still
  // offer a fit window starting that morning — the playable window has
  // to be floored at "now", not PLAYABLE_START_HOUR.
  test('a search for today floors the fit window at the current hour, not the morning', async () => {
    const now = new Date(2027, 3, 13, 16, 0); // 4pm, April 13 2027
    const today = toISODate(now);
    const res = await search({ ...PREFS, date: today }, 'distance', now);
    const withFit = res.rows.filter((r) => r.fit !== null);
    expect(withFit.length).toBeGreaterThan(0);
    for (const row of withFit) {
      expect(row.fit!.fromHour).toBeGreaterThanOrEqual(16);
    }
  });

  // Regression (B4): an empty radius has nothing to blame on the
  // provider — it must not read as "the weather provider is down".
  test('an empty radius reports no-courses, not a provider outage', async () => {
    const res = await search({ ...PREFS, origin: { lat: 0, lon: 0 }, radiusMiles: 1 });
    expect(res.totalInRadius).toBe(0);
    expect(res.weather).toBe('no-courses');
  });

  // Regression (C3): once the play day is beyond the sunset horizon,
  // sunsetCall is always going to report 'too-far-out' regardless of
  // what a forecast fetch would say, so assembleSunset must not spend
  // four fetches (origin + 3 west samples) getting there.
  test('a day beyond the sunset horizon skips the sunset fetches entirely', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, json: async () => hourlyFixture() });
    vi.stubGlobal('fetch', fetchSpy);

    const beyondSunsetHorizon = toISODate(new Date(Date.now() + 4 * 24 * 60 * 60 * 1000));
    const res = await search({ ...PREFS, date: beyondSunsetHorizon });

    expect(res.sunset).toEqual({ known: false, reason: 'too-far-out' });
    // One fetch per in-radius course, and none at all for the sunset
    // assembly (which would otherwise add 4 more).
    // One batched call for the courses and nothing else. Counting ALL
    // calls, not just batched ones, is what proves the sunset assembly
    // made none — a filtered count would still pass with the
    // beyond-horizon short-circuit removed, since the sunset's four
    // single-point requests are exactly what the filter drops.
    expect(fetchSpy).toHaveBeenCalledTimes(1);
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

  // Regression (A2): a missing lat/lon used to parse as the number
  // zero (Number(null) is 0, and 0 is finite) rather than being
  // rejected, so a request that simply forgot ?lat=&lon= got a 200
  // with an origin at (0°, 0°) instead of a 400.
  test('a request missing lat and lon entirely is rejected, not defaulted to (0, 0)', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const response = await GET(
      requestFor({
        radiusMiles: String(PREFS.radiusMiles),
        date: PREFS.date,
        minQuality: String(PREFS.minQuality),
        minTempF: String(PREFS.minTempF),
      }),
    );
    expect(response.status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  // Regression (A2 / deferred item 21): minQuality must be one of
  // 0|1|2|3, not any finite number blindly cast to Quality.
  test('an out-of-range minQuality is rejected rather than cast', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const response = await GET(
      requestFor({
        lat: String(PREFS.origin.lat),
        lon: String(PREFS.origin.lon),
        radiusMiles: String(PREFS.radiusMiles),
        date: PREFS.date,
        minQuality: '7',
        minTempF: String(PREFS.minTempF),
      }),
    );
    expect(response.status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  test('a wide search costs a handful of requests, not one per course', async () => {
    const spy = stubDefaultWeather();
    const data = await search({ ...PREFS, radiusMiles: 50 }, 'distance');
    // Chunked at MAX_POINTS_PER_REQUEST, so a 50-mile radius over 275
    // courses is two requests rather than the ~190 it used to be.
    expect(data.totalInRadius).toBeGreaterThan(100);
    expect(batchedCalls(spy).length).toBeLessThanOrEqual(
      Math.ceil(data.totalInRadius / MAX_POINTS_PER_REQUEST),
    );
    expect(batchedCalls(spy).length).toBeLessThan(data.totalInRadius / 10);
  });

  test('each course gets its own forecast, not its neighbour\'s', async () => {
    // The batched response is positional. Mis-pairing would put every
    // course's weather on a different course, silently and plausibly.
    stubDefaultWeather((i) => 50 + i);
    const data = await search({ ...PREFS, radiusMiles: 25 }, 'distance');
    const highs = data.rows.map((r) => r.forecast?.highF);
    expect(new Set(highs).size).toBe(highs.length);
  });

  test('a hidden course is left out of the search', async () => {
    stubDefaultWeather();
    const before = await search(PREFS, 'distance');
    const victim = before.rows[0].course.id;
    hideCourse(victim);
    const after = await search(PREFS, 'distance');
    expect(after.rows.find((r) => r.course.id === victim)).toBeUndefined();
    expect(after.totalInRadius).toBe(before.totalInRadius - 1);
  });

  test('a hidden course costs no forecast at all', async () => {
    const spy = stubDefaultWeather();
    const before = await search(PREFS, 'distance');
    hideCourse(before.rows[0].course.id);
    spy.mockClear();
    await search(PREFS, 'distance');
    const url = batchedCalls(spy)[0][0] as string;
    const count = new URL(url).searchParams.get('latitude')!.split(',').length;
    expect(count).toBe(before.rows.length - 1);
  });

  test('a search matching no courses asks for no weather', async () => {
    const spy = stubDefaultWeather();
    await search({ ...PREFS, radiusMiles: 0.1 }, 'distance');
    expect(batchedCalls(spy)).toHaveLength(0);
  });

  // Review focus 5: the case a quality band could not express.
  test('a windy hour leaves the playable day even at the loosest conditions', async () => {
    stubDefaultWeatherWithWind(40);
    const blownOut = await search({ ...PREFS, minQuality: 0, minTempF: -99 }, 'distance');
    stubDefaultWeatherWithWind(5);
    const calm = await search({ ...PREFS, minQuality: 0, minTempF: -99 }, 'distance');
    expect(blownOut.rows[0].qualifyingHours).toBeLessThan(calm.rows[0].qualifyingHours);
    expect(blownOut.rows[0].qualifyingHours).toBe(0);
  });

  test('a calm day is unaffected by the wind rule', async () => {
    stubDefaultWeatherWithWind(5);
    const data = await search({ ...PREFS, minQuality: 0, minTempF: -99 }, 'distance');
    expect(data.rows[0].qualifyingHours).toBeGreaterThan(0);
  });

  test('a course blown out all day reports no hours rather than a failure', async () => {
    stubDefaultWeatherWithWind(40);
    const data = await search(PREFS, 'distance');
    expect(data.rows[0]).toMatchObject({ status: 'ok', qualifyingHours: 0, fit: null });
  });

  test('a row carries the hours a golfer could actually play', async () => {
    stubDefaultWeather();
    const [row] = (await search(PREFS, 'distance')).rows;
    expect(row.playableHours.length).toBeGreaterThan(0);
    // Trimmed to daylight and calm air, not the whole 24.
    expect(row.playableHours.length).toBeLessThan(24);
  });

  test('those hours are the ones the server judged against', async () => {
    stubDefaultWeather();
    const [row] = (await search({ ...PREFS, minQuality: 0, minTempF: -99 }, 'distance')).rows;
    expect(row.qualifyingHours).toBe(row.playableHours.length);
  });

  test('a windy day leaves fewer hours on the row, not just a lower count', async () => {
    stubDefaultWeatherWithWind(40);
    const [row] = (await search(PREFS, 'distance')).rows;
    expect(row.playableHours).toEqual([]);
  });

  // Review focus 2 and 3: unknown weather is not a bad match.
  test('a course past the horizon carries no hours but still appears', async () => {
    stubDefaultWeather();
    const data = await search({ ...PREFS, date: FAR_DATE }, 'distance');
    expect(data.rows.length).toBeGreaterThan(0);
    expect(data.rows.every((r) => r.status === 'beyond-horizon')).toBe(true);
    expect(data.rows.every((r) => r.playableHours.length === 0)).toBe(true);
  });

  test('a course whose forecast failed is distinguishable from one past the horizon', async () => {
    stubWeather({ status: 'unavailable', reason: 'offline' });
    const data = await search(PREFS, 'distance');
    expect(data.rows.every((r) => r.status === 'unavailable')).toBe(true);
  });
});
