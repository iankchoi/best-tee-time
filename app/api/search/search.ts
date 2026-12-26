import type { Course, LatLon } from '../../../lib/courses/types';
import { allCourses } from '../../../lib/courses/directory';
import { hiddenCourseIds } from '../../../lib/courses/hidden';
import { coursesWithin, distanceMiles } from '../../../lib/geo/distance';
import { sunTimes } from '../../../lib/daylight/sun';
import { fetchDayForecast, fetchDayForecasts } from '../../../lib/weather/open-meteo';
import type { DayForecast, HourlyConditions } from '../../../lib/weather/types';
import type { Quality } from '../../../lib/search/quality';
import { isWindPlayable } from '../../../lib/search/wind';
import { bestFitWindow, countQualifyingHours } from '../../../lib/search/fit-window';
import { sortCourses, type ScoredCourse, type SortKey } from '../../../lib/search/sort';
import { recordSnapshot } from '../../../lib/db/snapshots';

export type SearchPrefs = {
  origin: LatLon;
  radiusMiles: number;
  /** YYYY-MM-DD, a single local calendar day. */
  date: string;
  minQuality: Quality;
  minTempF: number;
};

export type SearchResponse = {
  rows: ScoredCourse[];
  /**
   * 'no-courses' means the radius itself came back empty — there was
   * nothing to ask a weather provider about, which is a different fact
   * than the provider having failed. Keeping it distinct from
   * 'unavailable' stops an empty-radius search from reading as "the
   * weather provider is down" when nothing actually went wrong (see
   * B4 in the fix-wave report).
   */
  weather: 'ok' | 'beyond-horizon' | 'unavailable' | 'no-courses';
  totalInRadius: number;
};

/**
 * Earliest hour (local, 0-23) a tee time is ever considered playable.
 *
 * `lib/daylight/sun.ts` exposes only the evening boundary — sunset and
 * civil twilight end — not a morning counterpart; no sunrise or civil
 * dawn function exists there, and adding one is out of this task's
 * scope. 6am is a conservative, hand-picked floor chosen only to stop a
 * clear, warm pre-dawn hour from being counted as "playable" and
 * dragging a fit window's start back toward midnight — it is an
 * assumption, not a fact derived from anything in this codebase (the
 * `Course` type carries no opening-hours field). It is almost certainly
 * too late for part of the season: Massachusetts sunrise is as early as
 * ~5:10am in June, so this floor will clip genuinely playable early
 * hours in late spring and summer. Revisit once a sunrise/civil-dawn
 * calculation exists to replace this fixed number with a real one.
 */
const PLAYABLE_START_HOUR = 6;

/** Local noon on the calendar day `dateStr` names, so sunTimes (which only
 * reads the day-of-year out of its `date` argument) gets an unambiguous day. */
function localNoonFor(dateStr: string): Date {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year, month - 1, day, 12, 0, 0);
}

/** Local calendar-day distance from `now` to `dateStr`, matching the diff
 * lib/weather/horizon.ts computes internally (duplicated here in miniature
 * since that function returns only a boolean, not the day count itself). */
function daysAheadFor(dateStr: string, now: Date): number {
  const [year, month, day] = dateStr.split('-').map(Number);
  const target = new Date(year, month - 1, day);
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - todayStart.getTime()) / 86400000);
}

/** The day's hours a tee time could actually be played in: no earlier than
 * `startHour`, no later than the hour civil twilight ends in (inclusive,
 * since that hour is still partly lit). `startHour` is PLAYABLE_START_HOUR
 * on any other day, but is floored to the current hour by the caller when
 * the search is for today — see `earliestPlayableHour` — so an afternoon
 * search for today doesn't still offer a fit window starting that
 * morning. */
function playableHours(
  hours: HourlyConditions[],
  civilTwilightEnd: Date,
  startHour: number,
): HourlyConditions[] {
  const lastPlayableHour = civilTwilightEnd.getHours();
  // Wind joins daylight here rather than in the quality grade, so every
  // consumer downstream — the fit window, the qualifying-hour count,
  // the course page's grid — inherits it without knowing about wind.
  // An hour removed cannot be argued back in by a conditions chip.
  return hours.filter(
    (h) => h.hour >= startHour && h.hour <= lastPlayableHour && isWindPlayable(h),
  );
}

/**
 * The earliest hour a tee time can still be considered playable for this
 * search: PLAYABLE_START_HOUR on any day other than today, or whichever
 * is later of PLAYABLE_START_HOUR and the current hour when `prefs.date`
 * names today (see A1 in the fix-wave report — without this, a search
 * made at 4pm today still offered an 11am fit window and 7am tee times,
 * hours that had already passed).
 */
function earliestPlayableHour(dateStr: string, now: Date): number {
  if (daysAheadFor(dateStr, now) !== 0) return PLAYABLE_START_HOUR;
  return Math.max(PLAYABLE_START_HOUR, now.getHours());
}

/**
 * 'no-courses' when the radius had nothing in it at all — there is
 * nothing to blame on the provider in that case, just an empty search
 * (see B4 in the fix-wave report: an empty-radius search used to fall
 * through to 'unavailable' and claim a provider outage that never
 * happened). Otherwise 'ok' if anything came back, 'beyond-horizon' if
 * nothing did but the date explains why, else 'unavailable'.
 */
function summarizeWeather(
  results: Awaited<ReturnType<typeof fetchDayForecast>>[],
): SearchResponse['weather'] {
  if (results.length === 0) return 'no-courses';
  const statuses = new Set(results.map((r) => r.status));
  if (statuses.has('ok')) return 'ok';
  if (statuses.has('beyond-horizon')) return 'beyond-horizon';
  return 'unavailable';
}

/**
 * Runs one search: filters the directory to the travel radius, fetches a
 * forecast per course inside the horizon, builds a fit window and
 * qualifying-hour count for each, records a snapshot per course and
 * sorts. Only the radius ever removes a course from `rows` — a course
 * failing the temperature or conditions filter stays, just with the
 * failing part left unmet.
 */
export async function search(
  prefs: SearchPrefs,
  sortKey: SortKey = 'distance',
  now: Date = new Date(),
): Promise<SearchResponse> {
  // A course the author has hidden never reaches the forecast call, and
  // is not counted among what was in radius — it is not a course he was
  // offered and declined, it is one he has taken out of his own search.
  const hidden = hiddenCourseIds();
  const inRadius = coursesWithin(allCourses(), prefs.origin, prefs.radiusMiles).filter(
    (course) => !hidden.has(course.id),
  );
  const totalInRadius = inRadius.length;

  // One request for every course in radius rather than one each. At 275
  // courses a 50-mile search is ~190 of them; as separate requests that
  // is slow and close to Open-Meteo's free-tier ceiling.
  const rowResults = await fetchDayForecasts(inRadius, prefs.date, now);

  const rows = inRadius.map((course, i) => buildRow(course, prefs, rowResults[i], now));
  const weather = summarizeWeather(rowResults);

  return { rows: sortCourses(rows, sortKey), weather, totalInRadius };
}

/**
 * Builds one course's row from a forecast that's already been fetched.
 * Forecast, fit window and snapshot are all skipped together whenever the
 * fetch didn't come back 'ok' — a course beyond the horizon or hit by a
 * provider outage still appears, just without weather-derived fields
 * (never a fit window built on no data). `status` carries that same
 * per-course result forward on the row itself (see B5 in the fix-wave
 * report) — a search-wide 'ok' doesn't mean every course's own fetch
 * succeeded, so a reader that only has the aggregate can mislabel one
 * course's real provider failure as a horizon limit just because other
 * courses in the same search came back fine.
 */
function buildRow(
  course: Course,
  prefs: SearchPrefs,
  result: Awaited<ReturnType<typeof fetchDayForecast>>,
  now: Date,
): ScoredCourse {
  const miles = distanceMiles(prefs.origin, course);

  if (result.status !== 'ok') {
    return {
      course, miles, forecast: null, fit: null, qualifyingHours: 0,
      playableHours: [], status: result.status,
    };
  }

  const forecast: DayForecast = result.forecast;
  const { civilTwilightEnd } = sunTimes(course, localNoonFor(prefs.date));
  const startHour = earliestPlayableHour(prefs.date, now);
  const playable = playableHours(forecast.hours, civilTwilightEnd, startHour);
  const fit = bestFitWindow(playable, prefs.minQuality, prefs.minTempF);
  const qualifyingHours = countQualifyingHours(playable, prefs.minQuality, prefs.minTempF);

  recordSnapshot(course.id, prefs.date, forecast);

  return { course, miles, forecast, fit, qualifyingHours, playableHours: playable, status: 'ok' };
}
