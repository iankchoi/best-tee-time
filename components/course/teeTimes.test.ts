import { describe, test, expect } from 'vitest';
import type { HourlyConditions } from '../../lib/weather/types';
import { buildTeeTimes } from './teeTimes';

// A mid-April evening with plenty of daylight — civil twilight well
// after 7pm — so an early tee time comfortably finishes a full round
// regardless of how many holes that round turns out to be capped at.
const PLENTY_OF_DAYLIGHT = new Date(2027, 3, 13, 19, 50);
const DATE = '2027-04-13';

describe('buildTeeTimes — round-length regression (task-12 fix round 1)', () => {
  test('a 36-hole listing (two 18s sharing one directory entry) caps a round at 18, not 36', () => {
    const slots = buildTeeTimes(DATE, PLENTY_OF_DAYLIGHT, 36);

    // 36 holes can never fit before dark — holesBeforeDark itself is
    // clamped to 18 — so no slot should ever report 36, and at least
    // one slot should report the capped 18.
    expect(slots.some((s) => s.holes === 36)).toBe(false);
    expect(slots.some((s) => s.holes === 18)).toBe(true);

    // Exactly one slot is flagged, and it's the latest one that still
    // finishes the (capped) round — not merely holds the most holes.
    const flagged = slots.filter((s) => s.bestLight);
    expect(flagged).toHaveLength(1);
    expect(flagged[0].holes).toBe(18);

    const fullRoundSlots = slots.filter((s) => s.holes === 18);
    expect(flagged[0]).toBe(fullRoundSlots[fullRoundSlots.length - 1]);
  });

  test('a 9-hole course finishes "the round" at 9 holes, and best light fires there', () => {
    const slots = buildTeeTimes(DATE, PLENTY_OF_DAYLIGHT, 9);

    // Never more than the course actually has, and the round-length
    // cap of 18 never applies here since 9 is already below it.
    expect(slots.every((s) => s.holes <= 9)).toBe(true);
    expect(slots.some((s) => s.holes === 9)).toBe(true);

    const flagged = slots.filter((s) => s.bestLight);
    expect(flagged).toHaveLength(1);
    expect(flagged[0].holes).toBe(9);

    const fullRoundSlots = slots.filter((s) => s.holes === 9);
    expect(flagged[0]).toBe(fullRoundSlots[fullRoundSlots.length - 1]);
  });
});

describe('buildTeeTimes — today floor (A1 fix-wave regression)', () => {
  test('a search for today never offers a slot earlier than now', () => {
    const now = new Date(2027, 3, 13, 16, 10); // 4:10pm, same day as DATE
    const slots = buildTeeTimes(DATE, PLENTY_OF_DAYLIGHT, 18, { now });
    expect(slots.length).toBeGreaterThan(0);
    for (const slot of slots) {
      expect(slot.time.getTime()).toBeGreaterThanOrEqual(now.getTime());
    }
  });

  test('a day other than today is unaffected by the current time', () => {
    const now = new Date(2099, 0, 1, 16, 0); // some other, unrelated day
    const withNow = buildTeeTimes(DATE, PLENTY_OF_DAYLIGHT, 18, { now });
    const withoutNow = buildTeeTimes(DATE, PLENTY_OF_DAYLIGHT, 18);
    expect(withNow.map((s) => s.time.getTime())).toEqual(withoutNow.map((s) => s.time.getTime()));
  });

  test('a now late enough to clear the whole day returns no slots at all', () => {
    const now = new Date(2027, 3, 13, 23, 0); // 11pm, long past civil twilight
    const slots = buildTeeTimes(DATE, PLENTY_OF_DAYLIGHT, 18, { now });
    expect(slots).toHaveLength(0);
  });
});

describe('buildTeeTimes — per-slot temperature and dimming (B2 fix-wave regression)', () => {
  function hour(h: number, tempF: number): HourlyConditions {
    return { hour: h, tempF, precipProbability: 5, cloudLow: 10, cloudMid: 10, cloudHigh: 10, windMph: 5 };
  }

  test('a slot reports its own hour temperature when a forecast is supplied', () => {
    const forecastHours = Array.from({ length: 24 }, (_, h) => hour(h, 60 + h));
    const slots = buildTeeTimes(DATE, PLENTY_OF_DAYLIGHT, 18, { forecastHours });
    expect(slots.every((s) => s.tempF !== null)).toBe(true);
    const sevenAm = slots.find((s) => s.time.getHours() === 7)!;
    expect(sevenAm.tempF).toBe(67);
  });

  test('a slot colder than minTempF is dimmed; a warmer one is not', () => {
    // Cold in the morning (48°), warm from 11am on (65°) — mirrors the
    // spec's "a course whose high is 61° but which is 49° at 8am should
    // not vanish from a 55° search" at the per-slot level.
    const forecastHours = Array.from({ length: 24 }, (_, h) => hour(h, h < 11 ? 48 : 65));
    const slots = buildTeeTimes(DATE, PLENTY_OF_DAYLIGHT, 18, {
      forecastHours,
      minQuality: 0,
      minTempF: 55,
    });
    const morning = slots.find((s) => s.time.getHours() === 7)!;
    const afternoon = slots.find((s) => s.time.getHours() === 11)!;
    expect(morning.dim).toBe(true);
    expect(afternoon.dim).toBe(false);
  });

  test('with no forecast supplied, nothing is dimmed and temperature is null', () => {
    const slots = buildTeeTimes(DATE, PLENTY_OF_DAYLIGHT, 18);
    expect(slots.every((s) => s.tempF === null && s.dim === false)).toBe(true);
  });
});
