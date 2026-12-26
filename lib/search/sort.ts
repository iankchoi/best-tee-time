import type { DayForecast, HourlyConditions } from '../weather/types';
import type { FitWindow } from './fit-window';
import type { Course } from '../courses/types';

export type SortKey = 'distance' | 'hours' | 'temperature' | 'rating';

export type ScoredCourse = {
  course: Course;
  miles: number;
  forecast: DayForecast | null;
  fit: FitWindow | null;
  qualifyingHours: number;
  /**
   * The hours this course could actually be played: daylight and calm
   * air already applied, and the past already trimmed when the search is
   * for today.
   *
   * Carried on the row so the browser can re-decide what fits when a
   * chip moves, without going back to the server. Empty whenever
   * `status` is not 'ok' — there is no day to report.
   */
  playableHours: HourlyConditions[];
  /** This course's own forecast fetch outcome — 'ok' only when `forecast`
   * is non-null. Kept distinct from the search-wide weather status so a
   * reader that only has the aggregate can't mislabel one course's own
   * provider failure as a horizon limit just because other courses in
   * the same search came back fine (see B5 in the fix-wave report). */
  status: 'ok' | 'beyond-horizon' | 'unavailable';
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
