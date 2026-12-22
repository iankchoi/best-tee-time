import type { DayForecast } from '../weather/types';
import type { FitWindow } from './fit-window';
import type { Course } from '../courses/types';

export type SortKey = 'distance' | 'hours' | 'temperature' | 'rating';

export type ScoredCourse = {
  course: Course;
  miles: number;
  forecast: DayForecast | null;
  fit: FitWindow | null;
  qualifyingHours: number;
};

/**
 * Sort courses by the given key, returning a new array.
 * Under weather keys ('hours', 'temperature'), a null forecast always sorts last.
 * Under any key, ties break on distance.
 * Under 'distance' and 'rating', a null forecast is irrelevant to ordering.
 */
export function sortCourses(rows: ScoredCourse[], key: SortKey): ScoredCourse[] {
  // Create a new array to avoid mutating the input
  const sorted = [...rows];

  sorted.sort((a, b) => {
    // Choose the comparator based on the sort key
    let cmp: number;

    switch (key) {
      case 'distance':
        cmp = compareDistance(a, b);
        break;
      case 'hours':
        cmp = compareHours(a, b);
        break;
      case 'temperature':
        cmp = compareTemperature(a, b);
        break;
      case 'rating':
        cmp = compareRating(a, b);
        break;
      default:
        // Exhaustiveness check
        const _exhaustive: never = key;
        return _exhaustive;
    }

    // If not a tie, return the comparison result
    if (cmp !== 0) return cmp;

    // Break ties on distance (always relevant as a tiebreaker)
    return compareDistance(a, b);
  });

  return sorted;
}

/**
 * Compare by distance (ascending: closer first).
 */
function compareDistance(a: ScoredCourse, b: ScoredCourse): number {
  return a.miles - b.miles;
}

/**
 * Compare by qualifying hours (descending: more hours first).
 * A null forecast always sorts last.
 */
function compareHours(a: ScoredCourse, b: ScoredCourse): number {
  // Null forecasts sort last
  if (a.forecast === null && b.forecast === null) return 0;
  if (a.forecast === null) return 1;  // a last
  if (b.forecast === null) return -1; // b last

  // Compare by qualifying hours (descending)
  return b.qualifyingHours - a.qualifyingHours;
}

/**
 * Compare by temperature (descending: warmer first).
 * A null forecast always sorts last.
 */
function compareTemperature(a: ScoredCourse, b: ScoredCourse): number {
  // Null forecasts sort last
  if (a.forecast === null && b.forecast === null) return 0;
  if (a.forecast === null) return 1;  // a last
  if (b.forecast === null) return -1; // b last

  // Compare by high temperature (descending)
  return b.forecast.highF - a.forecast.highF;
}

/**
 * Compare by rating (descending: higher rating first).
 * A null rating sorts last.
 * A null forecast is irrelevant.
 */
function compareRating(a: ScoredCourse, b: ScoredCourse): number {
  const ratingA = a.course.rating;
  const ratingB = b.course.rating;

  // Handle null ratings
  if (ratingA === null && ratingB === null) return 0;
  if (ratingA === null) return 1;  // a last
  if (ratingB === null) return -1; // b last

  // Compare by rating (descending)
  return ratingB - ratingA;
}
