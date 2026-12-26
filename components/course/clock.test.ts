import { describe, expect, test } from 'vitest';
import { formatClockTime } from './clock';

/** Local time on an arbitrary day; only the clock matters here. */
const at = (h: number, m = 0) => new Date(2027, 3, 13, h, m);

describe('formatClockTime', () => {
  test('an on-the-hour time drops the minutes', () => {
    expect(formatClockTime(at(7))).toBe('7am');
  });

  test('a time past the hour keeps them, zero-padded', () => {
    expect(formatClockTime(at(14, 20))).toBe('2:20pm');
    expect(formatClockTime(at(16, 5))).toBe('4:05pm');
  });

  test('noon and midnight do not read as zero', () => {
    expect(formatClockTime(at(12))).toBe('12pm');
    expect(formatClockTime(at(0))).toBe('12am');
  });

  test('morning and afternoon are told apart', () => {
    expect(formatClockTime(at(11, 59))).toBe('11:59am');
    expect(formatClockTime(at(12, 1))).toBe('12:01pm');
  });
});
