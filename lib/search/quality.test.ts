import { describe, test, expect } from 'vitest';
import type { HourlyConditions } from '../weather/types';
import { qualityOf } from './quality';

/**
 * Builds one hour of conditions with sensible defaults, overridden by
 * whatever the test cares about. `precip`, `low`, `mid` and `high` are
 * short aliases for the HourlyConditions fields under test.
 */
function h(overrides: {
  hour?: number;
  tempF?: number;
  precip?: number;
  low?: number;
  mid?: number;
  high?: number;
  wind?: number;
} = {}): HourlyConditions {
  return {
    hour: overrides.hour ?? 12,
    tempF: overrides.tempF ?? 70,
    precipProbability: overrides.precip ?? 0,
    cloudLow: overrides.low ?? 0,
    cloudMid: overrides.mid ?? 0,
    cloudHigh: overrides.high ?? 0,
    windMph: overrides.wind ?? 5,
  };
}

describe('qualityOf', () => {
  test('clear and dry is ideal', () => {
    expect(qualityOf(h({ precip: 0, low: 5, mid: 10, high: 10 }))).toBe(3);
  });

  test('rain is the lowest band however warm', () => {
    expect(qualityOf(h({ precip: 80, tempF: 75 }))).toBe(0);
  });

  test('heavy low cloud without rain is marginal, not ideal', () => {
    expect(qualityOf(h({ precip: 5, low: 90, mid: 60, high: 40 }))).toBe(1);
  });
});
