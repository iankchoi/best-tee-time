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

  test('an empty west sample array is non-finite, not a silent guess', () => {
    const s = scoreSunset(h({ low: 5, mid: 40, high: 60 }), []);
    expect(Number.isFinite(s)).toBe(false);
  });

  test('a fully clear sky at both ends (0 everywhere) stays unremarkable', () => {
    const s = scoreSunset(h({ low: 0, mid: 0, high: 0 }), [h({ low: 0, mid: 0, high: 0 })]);
    expect(s).toBeGreaterThanOrEqual(0);
    expect(s).toBeLessThan(50);
  });

  test('a fully overcast sky at both ends (100 everywhere) is gated to zero', () => {
    const s = scoreSunset(h({ low: 100, mid: 100, high: 100 }), [
      h({ low: 100, mid: 100, high: 100 }),
    ]);
    expect(s).toBe(0);
  });

  test('a fully overcast local sky behind a fully clear west clamps to the maximum', () => {
    const s = scoreSunset(h({ low: 100, mid: 100, high: 100 }), [h({ low: 0, mid: 0, high: 0 })]);
    expect(s).toBe(100);
  });
});

describe('sunsetCall', () => {
  test('beyond two days the call is unknown, not a guess', () => {
    expect(sunsetCall(95, 4)).toEqual({ known: false, reason: 'too-far-out' });
  });

  test('a missing score reports unavailable', () => {
    expect(sunsetCall(null, 1)).toEqual({ known: false, reason: 'unavailable' });
  });

  test('a non-finite score (e.g. from an empty west sample array) reports unavailable, not a confident guess', () => {
    expect(sunsetCall(NaN, 1)).toEqual({ known: false, reason: 'unavailable' });
  });

  test('a poor score inside the horizon is known but not good', () => {
    const call = sunsetCall(20, 1);
    expect(call).toMatchObject({ known: true, good: false });
  });

  test('today (daysAhead 0) is within the horizon', () => {
    const call = sunsetCall(70, 0);
    expect(call.known).toBe(true);
  });

  // Regression: the note must describe the selected play day, not
  // always "tonight" (see spec: "The sunset note describes the selected
  // play day, not tonight").
  test('the note names the day the caller passes, not a hardcoded "tonight"', () => {
    const good = sunsetCall(95, 1, 'tomorrow evening');
    expect(good).toMatchObject({ known: true, good: true });
    if (good.known) expect(good.note).toMatch(/tomorrow evening/);
    expect(good.known && good.note).not.toMatch(/\btonight\b/);

    const poor = sunsetCall(10, 2, 'Thursday evening');
    expect(poor).toMatchObject({ known: true, good: false });
    if (poor.known) expect(poor.note).toMatch(/Thursday evening/);

    const soso = sunsetCall(40, 0, 'tonight');
    expect(soso).toMatchObject({ known: true, good: false });
    if (soso.known) expect(soso.note).toMatch(/tonight/);
  });
});
