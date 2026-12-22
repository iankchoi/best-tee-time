import { describe, test, expect } from 'vitest';
import type { HourlyConditions } from '../weather/types';
import { westSamplePoints, scoreSunset, sunsetCall } from './heuristic';

/**
 * Builds one hour of conditions with sensible defaults, overridden by
 * whatever the test cares about. `low`, `mid` and `high` are short
 * aliases for the HourlyConditions cloud fields under test.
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
    hour: overrides.hour ?? 19,
    tempF: overrides.tempF ?? 65,
    precipProbability: overrides.precip ?? 0,
    cloudLow: overrides.low ?? 0,
    cloudMid: overrides.mid ?? 0,
    cloudHigh: overrides.high ?? 0,
    windMph: overrides.wind ?? 5,
  };
}

describe('westSamplePoints', () => {
  test('west sample points lie west of the origin at the same latitude', () => {
    const pts = westSamplePoints({ lat: 42.46, lon: -71.35 });
    expect(pts).toHaveLength(3);
    for (const p of pts) {
      expect(p.lon).toBeLessThan(-71.35);
      expect(p.lat).toBeCloseTo(42.46, 1);
    }
    expect(pts[2].lon).toBeLessThan(pts[0].lon); // further west is further out
  });
});

describe('scoreSunset', () => {
  test('high cloud overhead with a clear western horizon scores well', () => {
    const s = scoreSunset(h({ low: 5, mid: 40, high: 60 }), [h({ low: 5, mid: 5, high: 10 })]);
    expect(s).toBeGreaterThan(60);
  });

  test('an overcast western horizon kills the score however good the local sky', () => {
    const s = scoreSunset(h({ low: 5, mid: 40, high: 60 }), [h({ low: 95, mid: 90, high: 90 })]);
    expect(s).toBeLessThan(25);
  });

  test('a clear sky everywhere is unremarkable, not excellent', () => {
    const s = scoreSunset(h({ low: 2, mid: 2, high: 2 }), [h({ low: 2, mid: 2, high: 2 })]);
    expect(s).toBeLessThan(50);
  });
});

describe('sunsetCall', () => {
  test('beyond two days the call is unknown, not a guess', () => {
    expect(sunsetCall(95, 4)).toEqual({ known: false, reason: 'too-far-out' });
  });

  test('a missing score reports unavailable', () => {
    expect(sunsetCall(null, 1)).toEqual({ known: false, reason: 'unavailable' });
  });

  test('a poor score inside the horizon is known but not good', () => {
    const call = sunsetCall(20, 1);
    expect(call).toMatchObject({ known: true, good: false });
  });
});
