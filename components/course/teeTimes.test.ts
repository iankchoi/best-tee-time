import { describe, test, expect } from 'vitest';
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
