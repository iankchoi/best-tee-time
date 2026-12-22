import { describe, test, expect } from 'vitest';
import { distanceMiles, coursesWithin } from './distance';
import { allCourses } from '../courses/directory';

describe('distance', () => {
  test('distance between Boston and Worcester is about 38 miles', () => {
    const d = distanceMiles({ lat: 42.3601, lon: -71.0589 }, { lat: 42.2626, lon: -71.8023 });
    expect(d).toBeGreaterThan(36);
    expect(d).toBeLessThan(40);
  });

  test('distance to self is zero', () => {
    expect(distanceMiles({ lat: 42.3, lon: -71.1 }, { lat: 42.3, lon: -71.1 })).toBeCloseTo(0);
  });

  test('coursesWithin returns nearest first and excludes beyond the radius', () => {
    const origin = { lat: 42.46, lon: -71.35 };          // Concord
    const near = coursesWithin(allCourses(), origin, 25);
    const far  = coursesWithin(allCourses(), origin, 75);
    expect(far.length).toBeGreaterThan(near.length);
    const ds = near.map(c => distanceMiles(origin, c));
    expect([...ds].sort((a, b) => a - b)).toEqual(ds);
    expect(Math.max(...ds)).toBeLessThanOrEqual(25);
  });

  test('a radius containing nothing returns an empty array, not a throw', () => {
    expect(coursesWithin(allCourses(), { lat: 42.46, lon: -71.35 }, 0)).toEqual([]);
  });
});
