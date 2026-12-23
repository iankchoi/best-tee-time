import { beforeEach, describe, expect, test, vi } from 'vitest';
import { openDb } from '../lib/db/schema';
import { allRounds, createRound, setDb, updateAlert } from '../lib/rounds/store';
import type { Round } from '../lib/rounds/types';
import type { RoundChange } from '../lib/rounds/watch';
import type { DayForecast, ForecastResult, HourlyConditions } from '../lib/weather/types';
import { toISODate } from '../components/wizard/prefs';
import { refreshRounds } from './refresh-rounds';

vi.mock('../lib/db/connect', () => ({ ensureDb: vi.fn() }));

const forecastResult = vi.hoisted(() => ({ current: null as ForecastResult | null }));
const fetchSpy = vi.hoisted(() => ({ calls: 0 }));
vi.mock('../lib/weather/open-meteo', () => ({
  fetchDayForecast: vi.fn(async () => {
    fetchSpy.calls += 1;
    return forecastResult.current;
  }),
}));

const TODAY = toISODate(new Date());
const SOON = toISODate(new Date(Date.now() + 2 * 86400000));
const FAR = toISODate(new Date(Date.now() + 40 * 86400000));

function hour(h: number, over: Partial<HourlyConditions> = {}): HourlyConditions {
  return {
    hour: h,
    tempF: 60,
    precipProbability: 0,
    cloudLow: 5,
    cloudMid: 5,
    cloudHigh: 5,
    windMph: 6,
    ...over,
  };
}

function day(
  date: string,
  highF: number,
  over: (h: number) => Partial<HourlyConditions> = () => ({}),
): DayForecast {
  return { date, highF, hours: Array.from({ length: 24 }, (_, h) => hour(h, over(h))) };
}

const dryDay = (date = SOON) => day(date, 60);
const rainyAfternoon = (date = SOON) =>
  day(date, 60, (h) => (h >= 14 && h <= 19 ? { precipProbability: 70 } : {}));
const dayWithHigh = (highF: number, date = SOON) => day(date, highF, () => ({ tempF: highF }));

const RAIN: RoundChange = { kind: 'rain-appeared', note: 'Rain now 70% during your round.' };

/** A 2:20pm eighteen at George Wright, two days out. */
function seedRound(over: Partial<Round> = {}): Round {
  const round = createRound({
    courseId: over.courseId ?? 'george-wright-golf-course',
    date: over.date ?? SOON,
    teeTime: over.teeTime ?? '14:20',
    players: over.players ?? 4,
    holes: over.holes ?? 18,
    bookedAt: over.bookedAt ?? new Date().toISOString(),
    baselineJson: over.baselineJson === undefined ? JSON.stringify(dryDay()) : over.baselineJson,
  });
  if (over.alertState && over.alertState !== 'none') {
    updateAlert(round.id, over.alertState, over.alertJson ?? null);
  }
  return round;
}

beforeEach(() => {
  setDb(openDb(':memory:'));
  forecastResult.current = { status: 'ok', forecast: dryDay() };
  fetchSpy.calls = 0;
});

describe('refreshRounds', () => {
  test('a round whose forecast has turned comes back with its change raised', async () => {
    seedRound();
    forecastResult.current = { status: 'ok', forecast: rainyAfternoon() };
    const { changes } = await refreshRounds(TODAY);
    expect(Object.values(changes)[0].kind).toBe('rain-appeared');
  });

  test('the raised change is persisted, so it survives to the next page load', async () => {
    seedRound();
    forecastResult.current = { status: 'ok', forecast: rainyAfternoon() };
    await refreshRounds(TODAY);
    expect(allRounds()[0].alertState).toBe('raised');
    expect(JSON.parse(allRounds()[0].alertJson!).kind).toBe('rain-appeared');
  });

  test('an unchanged round stays quiet', async () => {
    seedRound();
    expect(await refreshRounds(TODAY)).toMatchObject({ changes: {} });
    expect(allRounds()[0].alertState).toBe('none');
  });

  test('a dismissed round stays quiet while the same change persists', async () => {
    seedRound({ alertState: 'dismissed', alertJson: JSON.stringify(RAIN) });
    forecastResult.current = { status: 'ok', forecast: rainyAfternoon() };
    expect(await refreshRounds(TODAY)).toMatchObject({ changes: {} });
    expect(allRounds()[0].alertState).toBe('dismissed');
  });

  test('a dismissed round speaks again when the weather moves further', async () => {
    seedRound({
      baselineJson: JSON.stringify(dayWithHigh(64)),
      alertState: 'dismissed',
      alertJson: JSON.stringify(RAIN),
    });
    forecastResult.current = { status: 'ok', forecast: dayWithHigh(50) };
    const { changes } = await refreshRounds(TODAY);
    expect(Object.values(changes)[0].kind).toBe('colder');
    expect(allRounds()[0].alertState).toBe('raised');
  });

  test('a round whose rain has gone away is told so, then goes quiet', async () => {
    seedRound({ alertState: 'raised', alertJson: JSON.stringify(RAIN) });
    // back to the forecast it was booked under: the rain that was
    // standing over this round is gone, which is worth one sentence.
    const { changes } = await refreshRounds(TODAY);
    expect(Object.values(changes)[0].kind).toBe('rain-cleared');
    expect(allRounds()[0].alertState).toBe('none');

    expect((await refreshRounds(TODAY)).changes).toEqual({});
  });

  test('the baseline is never overwritten by a later forecast', async () => {
    const baseline = JSON.stringify(dryDay());
    seedRound({ baselineJson: baseline });
    forecastResult.current = { status: 'ok', forecast: rainyAfternoon() };
    await refreshRounds(TODAY);
    expect(allRounds()[0].baselineJson).toBe(baseline);
  });

  test('a provider outage changes nothing and raises nothing', async () => {
    seedRound();
    forecastResult.current = { status: 'unavailable', reason: 'offline' };
    const { rounds, changes } = await refreshRounds(TODAY);
    expect(changes).toEqual({});
    expect(rounds).toHaveLength(1);
    expect(allRounds()[0].alertState).toBe('none');
  });

  test('an outage leaves a raised alert standing rather than silently clearing it', async () => {
    seedRound({ alertState: 'raised', alertJson: JSON.stringify(RAIN) });
    forecastResult.current = { status: 'unavailable', reason: 'offline' };
    const { changes } = await refreshRounds(TODAY);
    expect(Object.values(changes)[0].kind).toBe('rain-appeared');
    expect(allRounds()[0].alertState).toBe('raised');
  });

  test('a round beyond the horizon is returned without a weather claim', async () => {
    seedRound({ date: FAR, baselineJson: null });
    forecastResult.current = { status: 'beyond-horizon' };
    const { rounds, changes } = await refreshRounds(TODAY);
    expect(rounds).toHaveLength(1);
    expect(changes).toEqual({});
  });

  test('a past round is neither refreshed nor returned', async () => {
    seedRound({ date: '2020-01-01' });
    expect(await refreshRounds(TODAY)).toMatchObject({ rounds: [] });
    expect(fetchSpy.calls).toBe(0);
  });

  test('a round with no baseline still gets a forecast, for the figure on its card', async () => {
    // Recorded during a provider outage, so there is nothing to compare
    // against — but the home screen still has a temperature to show, and
    // "Not yet known" would be wrong once the day is inside the horizon.
    seedRound({ baselineJson: null });
    forecastResult.current = { status: 'ok', forecast: dayWithHigh(58) };
    const { changes, highs } = await refreshRounds(TODAY);
    expect(changes).toEqual({});
    expect(Object.values(highs)[0]).toBe(58);
  });

  test('a round whose course has left the directory costs no forecast call', async () => {
    seedRound({ courseId: 'a-course-that-closed' });
    const { rounds } = await refreshRounds(TODAY);
    expect(rounds).toHaveLength(1); // still on record for HomeView to skip
    expect(fetchSpy.calls).toBe(0);
  });

  // The spec's alert lifecycle, which the pure watcher cannot express:
  // "clearing is said once, then the alert goes quiet" and "dismissing
  // re-arms for further change rather than muting the round."
  describe('the alert lifecycle', () => {
    test('rain that appears and then vanishes is said once', async () => {
      seedRound(); // baseline dry
      forecastResult.current = { status: 'ok', forecast: rainyAfternoon() };
      expect(Object.values((await refreshRounds(TODAY)).changes)[0].kind).toBe('rain-appeared');

      // the rain goes away again
      forecastResult.current = { status: 'ok', forecast: dryDay() };
      const cleared = await refreshRounds(TODAY);
      expect(Object.values(cleared.changes)[0].kind).toBe('rain-cleared');
    });

    test('and then goes quiet, rather than repeating the good news', async () => {
      seedRound();
      forecastResult.current = { status: 'ok', forecast: rainyAfternoon() };
      await refreshRounds(TODAY);
      forecastResult.current = { status: 'ok', forecast: dryDay() };
      await refreshRounds(TODAY); // says it cleared
      expect((await refreshRounds(TODAY)).changes).toEqual({}); // and stops
    });

    test('a round booked in the rain that dries out says so once, not forever', async () => {
      // The other direction: the baseline itself is wet, so detectChange
      // reports rain-cleared on its own. It must still be said once.
      seedRound({ baselineJson: JSON.stringify(rainyAfternoon()) });
      forecastResult.current = { status: 'ok', forecast: dryDay() };
      expect(Object.values((await refreshRounds(TODAY)).changes)[0].kind).toBe('rain-cleared');
      expect((await refreshRounds(TODAY)).changes).toEqual({});
    });

    test('a standing rain warning keeps standing until it is dismissed', async () => {
      // Unlike clearing, rain still in the forecast is a condition, not
      // news: it is still true on the second look.
      seedRound();
      forecastResult.current = { status: 'ok', forecast: rainyAfternoon() };
      await refreshRounds(TODAY);
      expect(Object.values((await refreshRounds(TODAY)).changes)[0].kind).toBe('rain-appeared');
    });

    test('a dismissed rain alert does not mask a later temperature collapse', async () => {
      seedRound({ baselineJson: JSON.stringify(dayWithHigh(64)) });
      // Monday: rain arrives. The golfer reads it and dismisses it.
      forecastResult.current = {
        status: 'ok',
        forecast: { ...rainyAfternoon(), highF: 64 },
      };
      await refreshRounds(TODAY);
      updateAlert(allRounds()[0].id, 'dismissed', allRounds()[0].alertJson);

      // Tuesday: still raining, but now 20° colder too.
      forecastResult.current = {
        status: 'ok',
        forecast: { ...rainyAfternoon(), highF: 44 },
      };
      const { changes } = await refreshRounds(TODAY);
      expect(Object.values(changes)[0]?.kind).toBe('colder');
    });

    test('dismissing one change does not re-arm for that same change', async () => {
      seedRound();
      forecastResult.current = { status: 'ok', forecast: rainyAfternoon() };
      await refreshRounds(TODAY);
      updateAlert(allRounds()[0].id, 'dismissed', allRounds()[0].alertJson);
      expect((await refreshRounds(TODAY)).changes).toEqual({});
    });
  });

  test('the current high comes back for the home screen to show', async () => {
    seedRound();
    forecastResult.current = { status: 'ok', forecast: dayWithHigh(47) };
    const { highs } = await refreshRounds(TODAY);
    expect(Object.values(highs)[0]).toBe(47);
  });

  test('a round with no reachable forecast reports no high rather than a stale one', async () => {
    seedRound();
    forecastResult.current = { status: 'unavailable', reason: 'offline' };
    expect((await refreshRounds(TODAY)).highs).toEqual({});
  });

  test('several rounds each get their own verdict', async () => {
    seedRound({ teeTime: '08:00', holes: 9 }); // morning, finishes before the rain
    seedRound({ teeTime: '14:20', holes: 18 }); // afternoon, in it
    forecastResult.current = { status: 'ok', forecast: rainyAfternoon() };
    const { rounds, changes } = await refreshRounds(TODAY);
    expect(rounds).toHaveLength(2);
    expect(Object.keys(changes)).toHaveLength(1);
  });
});
