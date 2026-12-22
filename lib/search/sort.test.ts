import { describe, test, expect } from 'vitest';
import type { Course, Platform } from '../courses/types';
import type { DayForecast, HourlyConditions } from '../weather/types';
import { sortCourses, type SortKey, type ScoredCourse } from './sort';

let rowCounter = 0;

/**
 * Helper to build a ScoredCourse with sensible defaults for testing.
 * Overrides only the fields you care about.
 */
function row(overrides: Partial<ScoredCourse> = {}): ScoredCourse {
  rowCounter++;
  const defaultCourse: Course = {
    id: `course-${rowCounter}`,
    name: `Course ${rowCounter}`,
    town: 'Concord',
    lat: 42.46,
    lon: -71.35,
    holes: 18,
    par: 72,
    yards: 6500,
    slope: 135,
    rating: 73.5,
    placeId: null,
    bookingUrl: 'https://example.com',
    platform: 'none' as Platform,
  };

  const defaultHour: HourlyConditions = {
    hour: 12,
    tempF: 65,
    precipProbability: 10,
    cloudLow: 20,
    cloudMid: 30,
    cloudHigh: 40,
    windMph: 10,
  };

  const defaultForecast: DayForecast = {
    date: '2027-04-17',
    highF: 70,
    hours: Array.from({ length: 24 }, (_, i) => ({ ...defaultHour, hour: i })),
  };

  return {
    course: overrides.course ?? defaultCourse,
    miles: overrides.miles ?? 15,
    forecast: overrides.forecast === undefined ? defaultForecast : overrides.forecast,
    fit: overrides.fit ?? null,
    qualifyingHours: overrides.qualifyingHours ?? 5,
  };
}

describe('sortCourses', () => {
  test('sorting by hours counts qualifying hours and never averages the day', () => {
    const washedMorningPerfectAfternoon = row({ qualifyingHours: 7 });
    const mediocreAllDay = row({ qualifyingHours: 3 });
    expect(sortCourses([mediocreAllDay, washedMorningPerfectAfternoon], 'hours')[0])
      .toBe(washedMorningPerfectAfternoon);
  });

  test('courses without a forecast sort last under every weather key', () => {
    const withWeather = row({ qualifyingHours: 2 });
    const without = row({ forecast: null, qualifyingHours: 0 });
    for (const key of ['hours', 'temperature'] as SortKey[]) {
      expect(sortCourses([without, withWeather], key)[0]).toBe(withWeather);
    }
  });

  test('distance sorting works with no forecast at all', () => {
    const near = row({ forecast: null, miles: 5 });
    const far = row({ forecast: null, miles: 40 });
    expect(sortCourses([far, near], 'distance')[0]).toBe(near);
  });

  test('ties break on distance', () => {
    const near = row({ qualifyingHours: 4, miles: 8 });
    const far = row({ qualifyingHours: 4, miles: 30 });
    expect(sortCourses([far, near], 'hours')[0]).toBe(near);
  });
});
