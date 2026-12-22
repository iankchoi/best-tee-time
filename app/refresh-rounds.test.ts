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

  test('a round whose change has gone away goes quiet again', async () => {
    seedRound({ alertState: 'raised', alertJson: JSON.stringify(RAIN) });
    // back to the forecast it was booked under
    const { changes } = await refreshRounds(TODAY);
    expect(changes).toEqual({});
    expect(allRounds()[0].alertState).toBe('none');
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

  test('a round whose course has left the directory costs no forecast call', async () => {
    seedRound({ courseId: 'a-course-that-closed' });
    const { rounds } = await refreshRounds(TODAY);
    expect(rounds).toHaveLength(1); // still on record for HomeView to skip
    expect(fetchSpy.calls).toBe(0);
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
