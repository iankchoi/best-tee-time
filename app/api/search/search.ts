import type { Course, LatLon } from '../../../lib/courses/types';
import { allCourses } from '../../../lib/courses/directory';
import { coursesWithin, distanceMiles } from '../../../lib/geo/distance';
import { sunTimes } from '../../../lib/daylight/sun';
import { fetchDayForecast } from '../../../lib/weather/open-meteo';
import type { DayForecast, HourlyConditions } from '../../../lib/weather/types';
import { qualityOf, type Quality } from '../../../lib/search/quality';
import { bestFitWindow } from '../../../lib/search/fit-window';
import { sortCourses, type ScoredCourse, type SortKey } from '../../../lib/search/sort';
import { recordSnapshot } from '../../../lib/db/snapshots';
import {
  scoreSunset,
  sunsetCall,
  westSamplePoints,
  type SunsetCall,
} from '../../../lib/sunset/heuristic';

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
  weather: 'ok' | 'beyond-horizon' | 'unavailable';
  sunset: SunsetCall;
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
 * PLAYABLE_START_HOUR, no later than the hour civil twilight ends in
 * (inclusive, since that hour is still partly lit). */
function playableHours(hours: HourlyConditions[], civilTwilightEnd: Date): HourlyConditions[] {
  const lastPlayableHour = civilTwilightEnd.getHours();
  return hours.filter((h) => h.hour >= PLAYABLE_START_HOUR && h.hour <= lastPlayableHour);
}

function countQualifyingHours(
  hours: HourlyConditions[],
  minQuality: Quality,
  minTempF: number,
): number {
  return hours.filter((h) => qualityOf(h) >= minQuality && h.tempF >= minTempF).length;
}

/**
 * Assembles the evening's sunset call once for the whole search (see
 * Ruling 2 in the task brief): one forecast fetch for the origin plus one
 * per west sample point, the origin and west sunset-hour conditions fed
 * into `scoreSunset`, and the result handed to `sunsetCall` alongside how
 * many days out the play day is. A missing origin forecast, or any west
 * point coming back short, yields a null score — `sunsetCall` already
 * reports that as 'unavailable'.
 */
async function assembleSunset(
  prefs: SearchPrefs,
  now: Date,
): Promise<SunsetCall> {
  const daysAhead = daysAheadFor(prefs.date, now);
  const { sunset } = sunTimes(prefs.origin, localNoonFor(prefs.date));
  const sunsetHour = sunset.getHours();

  const westPoints = westSamplePoints(prefs.origin);
  const [originResult, ...westResults] = await Promise.all([
    fetchDayForecast(prefs.origin, prefs.date, now),
    ...westPoints.map((point) => fetchDayForecast(point, prefs.date, now)),
  ]);

  function sunsetHourConditions(
    result: Awaited<ReturnType<typeof fetchDayForecast>>,
  ): HourlyConditions | undefined {
    if (result.status !== 'ok') return undefined;
    return result.forecast.hours.find((h) => h.hour === sunsetHour);
  }

  const local = sunsetHourConditions(originResult);
  const west = westResults.map(sunsetHourConditions);

  let score: number | null = null;
  if (local && west.every((h): h is HourlyConditions => h !== undefined)) {
    score = scoreSunset(local, west);
  }

  return sunsetCall(score, daysAhead);
}

function summarizeWeather(
  results: Awaited<ReturnType<typeof fetchDayForecast>>[],
): SearchResponse['weather'] {
  const statuses = new Set(results.map((r) => r.status));
  if (statuses.has('ok')) return 'ok';
  if (statuses.has('beyond-horizon')) return 'beyond-horizon';
  return 'unavailable';
}

/**
 * Runs one search: filters the directory to the travel radius, fetches a
 * forecast per course inside the horizon, builds a fit window and
 * qualifying-hour count for each, records a snapshot per course, sorts,
 * and assembles the once-per-search sunset call. Only the radius ever
 * removes a course from `rows` — a course failing the temperature or
 * conditions filter stays, just with the failing part left unmet.
 */
export async function search(
  prefs: SearchPrefs,
  sortKey: SortKey = 'distance',
  now: Date = new Date(),
): Promise<SearchResponse> {
  const inRadius = coursesWithin(allCourses(), prefs.origin, prefs.radiusMiles);
  const totalInRadius = inRadius.length;

  const [rowResults, sunset] = await Promise.all([
    Promise.all(inRadius.map((course) => fetchDayForecast(course, prefs.date, now))),
    assembleSunset(prefs, now),
  ]);

  const rows = inRadius.map((course, i) => buildRow(course, prefs, rowResults[i]));
  const weather = summarizeWeather(rowResults);

  return { rows: sortCourses(rows, sortKey), weather, sunset, totalInRadius };
}

/**
 * Builds one course's row from a forecast that's already been fetched.
 * Forecast, fit window and snapshot are all skipped together whenever the
 * fetch didn't come back 'ok' — a course beyond the horizon or hit by a
 * provider outage still appears, just without weather-derived fields
 * (never a fit window built on no data).
 */
function buildRow(
  course: Course,
  prefs: SearchPrefs,
  result: Awaited<ReturnType<typeof fetchDayForecast>>,
): ScoredCourse {
  const miles = distanceMiles(prefs.origin, course);

  if (result.status !== 'ok') {
    return { course, miles, forecast: null, fit: null, qualifyingHours: 0 };
  }

  const forecast: DayForecast = result.forecast;
  const { civilTwilightEnd } = sunTimes(course, localNoonFor(prefs.date));
  const playable = playableHours(forecast.hours, civilTwilightEnd);
  const fit = bestFitWindow(playable, prefs.minQuality, prefs.minTempF);
  const qualifyingHours = countQualifyingHours(playable, prefs.minQuality, prefs.minTempF);

  recordSnapshot(course.id, prefs.date, forecast);

  return { course, miles, forecast, fit, qualifyingHours };
}
