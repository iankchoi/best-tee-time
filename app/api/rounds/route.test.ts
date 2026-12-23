import { beforeEach, describe, expect, test, vi } from 'vitest';
import { openDb } from '../../../lib/db/schema';
import { allRounds, createRound, setDb } from '../../../lib/rounds/store';
import type { ForecastResult } from '../../../lib/weather/types';
import type { RoundEvent } from '../../../lib/rounds/types';
import { toISODate } from '../../../components/wizard/prefs';
import { DELETE, POST } from './route';

// Same reasoning as app/api/search/route.test.ts: ensureDb() points the
// store at the real on-disk database. Every test here wires its own
// in-memory one through setDb, so ensureDb must not be allowed to run
// for real — it would replace that in-memory db on the first call and
// leave a stray .db file behind.
vi.mock('../../../lib/db/connect', () => ({ ensureDb: vi.fn() }));

const forecastResult = vi.hoisted(() => ({ current: null as ForecastResult | null }));
vi.mock('../../../lib/weather/open-meteo', () => ({
  fetchDayForecast: vi.fn(async () => forecastResult.current),
}));

/** Inside the 7-day horizon, computed off the real clock so this rots on
 * no particular date. */
const SOON = toISODate(new Date(Date.now() + 2 * 86400000));
/** Comfortably beyond it. */
const FAR = toISODate(new Date(Date.now() + 40 * 86400000));

const EVENT: RoundEvent = {
  courseId: 'george-wright-golf-course',
  date: SOON,
  teeTime: '14:20',
  players: 4,
  holes: 18,
};

function okForecast(date: string): ForecastResult {
  return {
    status: 'ok',
    forecast: {
      date,
      highF: 64,
      hours: Array.from({ length: 24 }, (_, hour) => ({
        hour,
        tempF: 64,
        precipProbability: 5,
        cloudLow: 10,
        cloudMid: 10,
        cloudHigh: 10,
        windMph: 6,
      })),
    },
  };
}

function postRound(body: unknown) {
  return POST(
    new Request('http://localhost/api/rounds', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

function deleteRoundRequest(id: number | string) {
  return DELETE(new Request(`http://localhost/api/rounds?id=${id}`, { method: 'DELETE' }));
}

beforeEach(() => {
  setDb(openDb(':memory:'));
  forecastResult.current = okForecast(SOON);
});

describe('POST /api/rounds', () => {
  test('recording a round inside the horizon stores the forecast as its baseline', async () => {
    const res = await postRound(EVENT);
    expect(res.status).toBe(200);
    const { round } = await res.json();
    expect(round.baselineJson).not.toBeNull();
    expect(JSON.parse(round.baselineJson).highF).toBe(64);
  });

  test('recording a round beyond the horizon stores no baseline rather than a guess', async () => {
    forecastResult.current = { status: 'beyond-horizon' };
    const { round } = await (await postRound({ ...EVENT, date: FAR })).json();
    expect(round.baselineJson).toBeNull();
  });

  test('a provider outage still records the round, with no baseline', async () => {
    forecastResult.current = { status: 'unavailable', reason: 'offline' };
    const res = await postRound(EVENT);
    expect(res.status).toBe(200);
    expect((await res.json()).round.baselineJson).toBeNull();
    expect(allRounds()).toHaveLength(1);
  });

  test('the recorded round carries what the golfer actually asked for', async () => {
    const { round } = await (await postRound({ ...EVENT, players: 2, holes: 9 })).json();
    expect(round).toMatchObject({ players: 2, holes: 9, teeTime: '14:20', courseId: EVENT.courseId });
    expect(round.alertState).toBe('none');
  });

  test('an unknown course is rejected', async () => {
    expect((await postRound({ ...EVENT, courseId: 'not-a-course' })).status).toBe(400);
  });

  test('a malformed tee time is rejected', async () => {
    expect((await postRound({ ...EVENT, teeTime: 'half four' })).status).toBe(400);
  });

  test('an unpadded tee time is stored padded, so it still sorts by hour', async () => {
    // Both the store's ordering and the home screen's calendar flag
    // compare tee_time as a string. "8:10" would sort after "15:40" and
    // light up the wrong round.
    const { round } = await (await postRound({ ...EVENT, teeTime: '8:10' })).json();
    expect(round.teeTime).toBe('08:10');
    expect(allRounds()[0].teeTime).toBe('08:10');
  });

  test('an impossible tee time is rejected', async () => {
    expect((await postRound({ ...EVENT, teeTime: '25:00' })).status).toBe(400);
  });

  test('a malformed date is rejected', async () => {
    expect((await postRound({ ...EVENT, date: '17/04/2027' })).status).toBe(400);
  });

  test('an out-of-range group size is rejected', async () => {
    expect((await postRound({ ...EVENT, players: 7 })).status).toBe(400);
  });

  test('a hole count this app does not book is rejected', async () => {
    expect((await postRound({ ...EVENT, holes: 12 })).status).toBe(400);
  });

  test('a body that is not JSON at all is rejected rather than throwing', async () => {
    const res = await POST(
      new Request('http://localhost/api/rounds', { method: 'POST', body: 'not json' }),
    );
    expect(res.status).toBe(400);
  });

  test('nothing is written when validation fails', async () => {
    await postRound({ ...EVENT, courseId: 'not-a-course' });
    expect(allRounds()).toEqual([]);
  });
});

describe('DELETE /api/rounds', () => {
  test('deleting a round removes it', async () => {
    const round = createRound({ ...EVENT, bookedAt: new Date().toISOString(), baselineJson: null });
    const res = await deleteRoundRequest(round.id);
    expect(res.status).toBe(200);
    expect(allRounds()).toEqual([]);
  });

  test('deleting a round it does not have reports not found', async () => {
    expect((await deleteRoundRequest(9999)).status).toBe(404);
  });

  test('a missing or malformed id is rejected rather than deleting nothing quietly', async () => {
    expect((await deleteRoundRequest('abc')).status).toBe(400);
  });
});
