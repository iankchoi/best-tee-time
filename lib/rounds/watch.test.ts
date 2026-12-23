import { describe, expect, test } from 'vitest';
import type { DayForecast, HourlyConditions } from '../weather/types';
import type { RoundEvent } from './types';
import { detectChange } from './watch';

const DATE = '2027-04-17';

/** A 2:20pm eighteen — runs 14:20 to 18:35. */
const AFTERNOON: RoundEvent = {
  courseId: 'george-wright-golf-course',
  date: DATE,
  teeTime: '14:20',
  players: 4,
  holes: 18,
};

/** An 8:00am nine — runs 08:00 to 10:07, done well before the evening. */
const MORNING: RoundEvent = { ...AFTERNOON, teeTime: '08:00', holes: 9 };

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

function day(over: Partial<HourlyConditions> | ((h: number) => Partial<HourlyConditions>) = {}): DayForecast {
  const pick = typeof over === 'function' ? over : () => over;
  return {
    date: DATE,
    highF: 60,
    hours: Array.from({ length: 24 }, (_, h) => hour(h, pick(h))),
  };
}

const dryDay = () => day();
const clearDay = () => day({ cloudLow: 0, cloudMid: 0, cloudHigh: 0 });
const overcastButDryDay = () => day({ cloudLow: 95, cloudMid: 90, cloudHigh: 80 });

/** Rain across the afternoon round's hours (14:00-19:00). */
const rainyAfternoon = () =>
  day((h) => (h >= 14 && h <= 19 ? { precipProbability: 70 } : {}));

/** Rain only after 17:00 — inside the afternoon round, outside the morning one. */
const rainyEvening = () => day((h) => (h >= 17 ? { precipProbability: 70 } : {}));

function dayWithHigh(highF: number): DayForecast {
  return { ...day({ tempF: highF }), highF };
}

describe('detectChange', () => {
  test('rain appearing where there was none is a change', () => {
    expect(detectChange(AFTERNOON, dryDay(), rainyAfternoon())?.kind).toBe('rain-appeared');
  });

  // "Said once" is the caller's job and lives in app/refresh-rounds.ts —
  // a pure function called once cannot demonstrate it. This only pins
  // that a round booked in the rain which dries out is reported at all.
  test('a round booked in the rain reports when it dries out', () => {
    expect(detectChange(AFTERNOON, rainyAfternoon(), dryDay())?.kind).toBe('rain-cleared');
  });

  test("rain outside the hours the round spans is not this round's problem", () => {
    expect(detectChange(MORNING, dryDay(), rainyEvening())).toBeNull();
  });

  test('that same evening rain does reach a round still on the course', () => {
    // The mirror of the test above: proves the hour filter is reading the
    // round's own span, not simply ignoring late hours for everyone.
    expect(detectChange(AFTERNOON, dryDay(), rainyEvening())?.kind).toBe('rain-appeared');
  });

  test('a large temperature drop is a change', () => {
    expect(detectChange(AFTERNOON, dayWithHigh(64), dayWithHigh(52))?.kind).toBe('colder');
  });

  test('a large temperature rise is a change', () => {
    expect(detectChange(AFTERNOON, dayWithHigh(52), dayWithHigh(64))?.kind).toBe('warmer');
  });

  test('a small temperature drift is not', () => {
    expect(detectChange(AFTERNOON, dayWithHigh(64), dayWithHigh(61))).toBeNull();
  });

  test('cloud cover changing is never a change', () => {
    expect(detectChange(AFTERNOON, clearDay(), overcastButDryDay())).toBeNull();
  });

  test('an unchanged forecast says nothing', () => {
    expect(detectChange(AFTERNOON, dryDay(), dryDay())).toBeNull();
  });

  test('a round with no baseline cannot have changed', () => {
    // Booked beyond the 7-day horizon: nothing was recorded to compare
    // against, and "unknown" is not "changed".
    expect(detectChange(AFTERNOON, null, rainyAfternoon())).toBeNull();
  });

  test('a missing current forecast is an outage, not a change', () => {
    expect(detectChange(AFTERNOON, dryDay(), null)).toBeNull();
  });

  test('rain and a temperature drop together report one change, not two', () => {
    const colderAndWet: DayForecast = { ...rainyAfternoon(), highF: 52 };
    expect(detectChange(AFTERNOON, dayWithHigh(64), colderAndWet)?.kind).toBe('rain-appeared');
  });

  test('the note names the number that moved', () => {
    expect(detectChange(AFTERNOON, dayWithHigh(64), dayWithHigh(52))?.note).toMatch(/52|12/);
  });

  test('a forecast with no hours at all is an outage, not clearing rain', () => {
    // An empty hours array is a provider that answered without data. Read
    // as "no rain in the round's hours" it would announce that rain had
    // cleared, which is a claim about weather nobody has.
    const empty: DayForecast = { date: DATE, highF: 60, hours: [] };
    expect(detectChange(AFTERNOON, rainyAfternoon(), empty)).toBeNull();
  });
});
