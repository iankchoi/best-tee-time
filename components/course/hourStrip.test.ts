import { describe, expect, test } from 'vitest';
import type { HourlyConditions } from '../../lib/weather/types';
import { NO_TEMP_FLOOR } from '../wizard/prefs';
import { buildHourStrip } from './hourStrip';

function hour(h: number, over: Partial<HourlyConditions> = {}): HourlyConditions {
  return {
    hour: h, tempF: 62, precipProbability: 0,
    cloudLow: 5, cloudMid: 5, cloudHigh: 5, windMph: 7,
    ...over,
  };
}

/** A clear day from `from` to `to` inclusive. */
const day = (from: number, to: number, over: Partial<HourlyConditions> = {}) =>
  Array.from({ length: to - from + 1 }, (_, i) => hour(from + i, over));

/** Clear in the listed hours, overcast in the rest. */
function dayWhereGood(from: number, to: number, good: number[]) {
  return day(from, to).map((h) =>
    good.includes(h.hour) ? h : { ...h, cloudLow: 95, cloudMid: 95, cloudHigh: 95 },
  );
}

describe('buildHourStrip', () => {
  test('every playable hour gets a cell, in order', () => {
    const cells = buildHourStrip(day(6, 19), 0, NO_TEMP_FLOOR);
    expect(cells.map((c) => c.hour)).toEqual([6,7,8,9,10,11,12,13,14,15,16,17,18,19]);
  });

  test('a cell carries its own figures', () => {
    const [cell] = buildHourStrip([hour(9, { tempF: 58, windMph: 11 })], 0, NO_TEMP_FLOOR);
    expect(cell).toMatchObject({ label: '9am', tempF: 58, windMph: 11 });
  });

  test('an hour below the temperature floor does not qualify', () => {
    const [cell] = buildHourStrip([hour(9, { tempF: 48 })], 0, 55);
    expect(cell.qualifies).toBe(false);
  });

  test('an hour too cloudy for what was asked does not qualify', () => {
    const [cell] = buildHourStrip([hour(9, { cloudLow: 95, cloudMid: 95, cloudHigh: 95 })], 3, NO_TEMP_FLOOR);
    expect(cell.qualifies).toBe(false);
  });

  test('the longest qualifying run is marked', () => {
    // 7-8 qualify and 11-15 qualify; the longer run is the one called out.
    const cells = buildHourStrip(dayWhereGood(6, 19, [7, 8, 11, 12, 13, 14, 15]), 2, NO_TEMP_FLOOR);
    expect(cells.filter((c) => c.inBestRun).map((c) => c.hour)).toEqual([11, 12, 13, 14, 15]);
  });

  test('hours outside the best run still show that they qualify', () => {
    const cells = buildHourStrip(dayWhereGood(6, 19, [7, 8, 11, 12, 13, 14, 15]), 2, NO_TEMP_FLOOR);
    expect(cells.find((c) => c.hour === 7)).toMatchObject({ qualifies: true, inBestRun: false });
  });

  test('a day with no playable hours is an empty strip, not an error', () => {
    expect(buildHourStrip([], 0, NO_TEMP_FLOOR)).toEqual([]);
  });

  test('a day where nothing qualifies still draws every hour', () => {
    const cells = buildHourStrip(day(6, 19), 3, 90);
    expect(cells).toHaveLength(14);
    expect(cells.every((c) => !c.qualifies)).toBe(true);
    expect(cells.every((c) => !c.inBestRun)).toBe(true);
  });

  test('noon reads as a word, not a zero', () => {
    expect(buildHourStrip([hour(12)], 0, NO_TEMP_FLOOR)[0].label).toBe('noon');
  });

  test('morning and afternoon are told apart', () => {
    const cells = buildHourStrip([hour(7), hour(19)], 0, NO_TEMP_FLOOR);
    expect(cells.map((c) => c.label)).toEqual(['7am', '7pm']);
  });

  test('a cell carries the condition band it was graded on', () => {
    const [clear] = buildHourStrip([hour(9)], 0, NO_TEMP_FLOOR);
    const [wet] = buildHourStrip([hour(9, { precipProbability: 80 })], 0, NO_TEMP_FLOOR);
    expect(clear.quality).toBeGreaterThan(wet.quality);
  });

  test('a single qualifying hour is its own best run', () => {
    const cells = buildHourStrip(dayWhereGood(6, 10, [8]), 2, NO_TEMP_FLOOR);
    expect(cells.filter((c) => c.inBestRun).map((c) => c.hour)).toEqual([8]);
  });
});
