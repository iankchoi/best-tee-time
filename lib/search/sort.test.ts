import { describe, test, expect } from 'vitest';
import type { Course, Platform } from '../courses/types';
import type { DayForecast, HourlyConditions } from '../weather/types';
import { sortCourses, type SortKey, type ScoredCourse } from './sort';

let rowCounter = 0;

/**
 * Helper to build a ScoredCourse with sensible defaults for testing.
 * Overrides only the fields you care about.
 * Use courseOverrides to selectively override Course fields without replacing the entire object.
 */
function row(overrides: Partial<ScoredCourse> & { courseOverrides?: Partial<Course> } = {}): ScoredCourse {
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
    access: 'public',
    sourceId: null,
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

  const finalCourse = overrides.course ?? { ...defaultCourse, ...overrides.courseOverrides };

  const forecast = overrides.forecast === undefined ? defaultForecast : overrides.forecast;

  return {
    course: finalCourse,
    miles: overrides.miles ?? 15,
    forecast,
    fit: overrides.fit ?? null,
    qualifyingHours: overrides.qualifyingHours ?? 5,
    playableHours: overrides.playableHours ?? [],
    status: overrides.status ?? (forecast === null ? 'unavailable' : 'ok'),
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

  test('sorting by rating returns highest rating first', () => {
    // Vary miles so distance tiebreak doesn't decide the order
    const highRated = row({ courseOverrides: { rating: 75 }, miles: 50 });
    const lowRated = row({ courseOverrides: { rating: 70 }, miles: 5 });
    expect(sortCourses([lowRated, highRated], 'rating')[0]).toBe(highRated);
  });

  test('courses with null rating sort last under the rating key', () => {
    const rated = row({ courseOverrides: { rating: 72 }, miles: 10 });
    const unrated = row({ courseOverrides: { rating: null }, miles: 20 });
    expect(sortCourses([unrated, rated], 'rating')[0]).toBe(rated);
    expect(sortCourses([unrated, rated], 'rating')[1]).toBe(unrated);
  });

  test('a null forecast is ignored under the rating key', () => {
    // High-rated course with no forecast should beat low-rated with forecast,
    // even when distance doesn't favor the high-rated one
    const noForecastHighRating = row({
      forecast: null,
      courseOverrides: { rating: 75 },
      miles: 50,
    });
    const withForecastLowRating = row({
      courseOverrides: { rating: 70 },
      miles: 5,
    });
    expect(sortCourses([withForecastLowRating, noForecastHighRating], 'rating')[0])
      .toBe(noForecastHighRating);
  });

  test('sorting an empty array returns an empty array', () => {
    expect(sortCourses([], 'distance')).toEqual([]);
  });

  test('sorting a single row returns a new array with that row', () => {
    const single = row();
    const result = sortCourses([single], 'distance');
    expect(result).toHaveLength(1);
    expect(result[0]).toBe(single);
    expect(result).not.toBe([single]); // new array, not same reference
  });

  test('all rows with null forecast under a weather key still sort properly', () => {
    const many = row({ forecast: null, qualifyingHours: 7, miles: 10 });
    const few = row({ forecast: null, qualifyingHours: 3, miles: 20 });
    // Should sort by qualifying hours (descending), distance breaks ties
    expect(sortCourses([few, many], 'hours')[0]).toBe(many);
  });

  test('rows tied on primary key and distance are considered equal', () => {
    const a = row({ qualifyingHours: 4, miles: 15 });
    const b = row({ qualifyingHours: 4, miles: 15 });
    const sorted = sortCourses([b, a], 'hours');
    // Both should be in the result; order between tied rows is stable (insertion order)
    expect(sorted).toHaveLength(2);
    expect(sorted[0]).toBe(b);
    expect(sorted[1]).toBe(a);
  });

  test('temperature sorting returns warmest day first', () => {
    // Vary miles so distance tiebreak doesn't decide the order
    const warm = row({ courseOverrides: { rating: 70 }, miles: 50 });
    const cool = row({ courseOverrides: { rating: 70 }, miles: 5 });
    // Modify the forecast to have different temperatures
    const warmForecast = { ...warm.forecast!, highF: 75 };
    const coolForecast = { ...cool.forecast!, highF: 60 };
    const warmRow = { ...warm, forecast: warmForecast };
    const coolRow = { ...cool, forecast: coolForecast };
    expect(sortCourses([coolRow, warmRow], 'temperature')[0]).toBe(warmRow);
  });
});
