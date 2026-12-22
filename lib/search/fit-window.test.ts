import { describe, test, expect } from 'vitest';
import type { HourlyConditions } from '../weather/types';
import { bestFitWindow, formatFitWindow } from './fit-window';

/**
 * Builds a genuine 24-hour day: hours listed in `good` get clear, dry
 * conditions that pass qualityOf at band 2 or above; every other hour
 * gets a rain probability past the quality module's own rain threshold,
 * so it genuinely fails qualityOf rather than being pre-labelled.
 * `tempF` applies to every hour, letting a test drive the whole day
 * below a temperature floor.
 */
function dayWhere({ good, tempF = 60 }: { good: number[]; tempF?: number }): HourlyConditions[] {
  return Array.from({ length: 24 }, (_, hour) => {
    const isGood = good.includes(hour);
    return {
      hour,
      tempF,
      precipProbability: isGood ? 0 : 60,
      cloudLow: 0,
      cloudMid: 0,
      cloudHigh: 0,
      windMph: 5,
    };
  });
}

describe('bestFitWindow', () => {
  test('names the longest unbroken qualifying run', () => {
    const w = bestFitWindow(dayWhere({ good: [11, 12, 13, 14, 15, 16, 17] }), 2, 55);
    expect(w).toEqual({ fromHour: 11, toHour: 18, intermittent: false });
  });

  test('marks a day whose good hours are split', () => {
    const w = bestFitWindow(dayWhere({ good: [8, 9, 14, 15, 16, 17] }), 2, 55);
    expect(w?.fromHour).toBe(14);
    expect(w?.intermittent).toBe(true);
  });

  test('returns null when no hour meets the request', () => {
    expect(bestFitWindow(dayWhere({ good: [] }), 2, 55)).toBeNull();
  });

  test('an hour below the temperature floor does not qualify however clear', () => {
    expect(bestFitWindow(dayWhere({ good: [13, 14], tempF: 48 }), 2, 55)).toBeNull();
  });
});

describe('formatFitWindow', () => {
  test('formats a window as a plain time range', () => {
    expect(formatFitWindow({ fromHour: 11, toHour: 18, intermittent: false }))
      .toBe('Fits 11am to 6pm');
  });

  test('formats a split window with its caveat', () => {
    expect(formatFitWindow({ fromHour: 14, toHour: 18, intermittent: true }))
      .toBe('Fits 2pm to 6pm, then on and off');
  });

  test('formats the no-window case without an empty range', () => {
    expect(formatFitWindow(null)).toBe('Never quite what you asked for');
  });

  test('formats noon without a zero', () => {
    expect(formatFitWindow({ fromHour: 12, toHour: 15, intermittent: false }))
      .toBe('Fits noon to 3pm');
  });
});
