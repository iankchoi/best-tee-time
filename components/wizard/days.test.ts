import { describe, test, expect } from 'vitest';
import { FORECAST_HORIZON_DAYS } from '../../lib/weather/types';
import { generateDayOptions } from './days';

// A fixed anchor rather than `new Date()` so this suite doesn't rot —
// the horizon math only cares about the gap between `from` and each
// generated day, not the real calendar date.
const FROM = new Date(2027, 3, 13); // Tuesday, April 13 2027

describe('generateDayOptions', () => {
  test('defaults to a span wider than the forecast horizon (B1 fix-wave regression)', () => {
    // Before this fix the default was 7 — exactly the horizon width —
    // so the picker could never reach a day beyond it. The fix-wave
    // report asks for 14 or 21; this only pins "wider than the
    // horizon", not an exact count, so a future retune doesn't have to
    // touch this test.
    const days = generateDayOptions(undefined, FROM);
    expect(days.length).toBeGreaterThan(FORECAST_HORIZON_DAYS);
  });

  test('every day within the forecast horizon is flagged weatherKnown, and every day beyond it is not', () => {
    const days = generateDayOptions(21, FROM);
    days.forEach((d, i) => {
      expect(d.weatherKnown).toBe(i < FORECAST_HORIZON_DAYS);
    });
  });

  test('at least one selectable day is beyond the horizon', () => {
    const days = generateDayOptions(21, FROM);
    expect(days.some((d) => !d.weatherKnown)).toBe(true);
  });
});
