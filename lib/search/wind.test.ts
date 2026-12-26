import { describe, expect, test } from 'vitest';
import type { HourlyConditions } from '../weather/types';
import { MAX_PLAYABLE_WIND_MPH, isWindPlayable } from './wind';

function hour(over: Partial<HourlyConditions> = {}): HourlyConditions {
  return {
    hour: 12, tempF: 62, precipProbability: 0,
    cloudLow: 5, cloudMid: 5, cloudHigh: 5, windMph: 8,
    ...over,
  };
}

describe('isWindPlayable', () => {
  test('a calm hour is playable', () => {
    expect(isWindPlayable(hour({ windMph: 8 }))).toBe(true);
  });

  test('a brisk hour is still playable', () => {
    // The point is to remove the handful of hours nobody would play, not
    // to second-guess a golfer who does not mind a breeze.
    expect(isWindPlayable(hour({ windMph: 18 }))).toBe(true);
  });

  test('a gale is not', () => {
    expect(isWindPlayable(hour({ windMph: 35 }))).toBe(false);
  });

  test('the ceiling itself is still playable', () => {
    expect(isWindPlayable(hour({ windMph: MAX_PLAYABLE_WIND_MPH }))).toBe(true);
  });

  test('a hair over the ceiling is not', () => {
    expect(isWindPlayable(hour({ windMph: MAX_PLAYABLE_WIND_MPH + 0.1 }))).toBe(false);
  });

  test('dead calm is playable', () => {
    expect(isWindPlayable(hour({ windMph: 0 }))).toBe(true);
  });
});
