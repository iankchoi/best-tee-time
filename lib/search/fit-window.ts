import type { HourlyConditions } from '../weather/types';
import { qualityOf, type Quality } from './quality';

export type FitWindow = {
  fromHour: number;
  /** Exclusive: one past the last qualifying hour. */
  toHour: number;
  /** True when qualifying hours exist outside the chosen run. */
  intermittent: boolean;
};

type Run = { fromHour: number; toHour: number };

/**
 * A count of good hours tells a golfer nothing if those are the hours
 * he is at work; the contiguous window he could actually play does.
 * This scans the day for runs of hours that meet both the quality bar
 * and the temperature floor, and returns the longest one. `intermittent`
 * flags whether other, shorter runs exist outside it, so a golfer who
 * only sees "11am to 2pm" knows there might be more good golf later
 * that this single window doesn't capture.
 */
export function bestFitWindow(
  hours: HourlyConditions[],
  minQuality: Quality,
  minTempF: number,
): FitWindow | null {
  const qualifies = (h: HourlyConditions) => qualityOf(h) >= minQuality && h.tempF >= minTempF;

  const runs: Run[] = [];
  let runStart: number | null = null;
  let runEnd: number | null = null;

  for (const hour of hours) {
    if (qualifies(hour)) {
      if (runStart !== null && runEnd !== null && hour.hour === runEnd + 1) {
        runEnd = hour.hour;
      } else {
        if (runStart !== null && runEnd !== null) runs.push({ fromHour: runStart, toHour: runEnd + 1 });
        runStart = hour.hour;
        runEnd = hour.hour;
      }
    } else if (runStart !== null && runEnd !== null) {
      runs.push({ fromHour: runStart, toHour: runEnd + 1 });
      runStart = null;
      runEnd = null;
    }
  }
  if (runStart !== null && runEnd !== null) {
    runs.push({ fromHour: runStart, toHour: runEnd + 1 });
  }

  if (runs.length === 0) return null;

  const longest = runs.reduce((best, run) =>
    run.toHour - run.fromHour > best.toHour - best.fromHour ? run : best,
  );

  return {
    fromHour: longest.fromHour,
    toHour: longest.toHour,
    intermittent: runs.length > 1,
  };
}

function formatHour(hour: number): string {
  const normalized = hour % 24;
  if (normalized === 0) return 'midnight';
  if (normalized === 12) return 'noon';
  const period = normalized < 12 ? 'am' : 'pm';
  const twelveHour = normalized % 12;
  return `${twelveHour}${period}`;
}

/**
 * Renders a FitWindow as the single phrase a golfer reads on a course
 * card. Always says "Fits" and never a weather word: the condition
 * icon elsewhere reports the weather, this reports fit only. Never
 * interpolates a null window into the string.
 */
export function formatFitWindow(w: FitWindow | null): string {
  // Short and factual. The earlier wording ("Never quite what you asked for")
  // read as a verdict on the golfer's choices rather than a label on the day,
  // and it repeated on every card in a cold-weather search.
  if (w === null) return 'Not a match';

  const range = `Fits ${formatHour(w.fromHour)} to ${formatHour(w.toHour)}`;
  return w.intermittent ? `${range}, then on and off` : range;
}

/**
 * How many of these hours meet both the quality bar and the temperature
 * floor. The same predicate `bestFitWindow` runs on, counted rather than
 * grouped into a run — so the window and the count can never disagree.
 *
 * Lives here rather than in the search because the browser needs it too:
 * it is what re-decides a course when a chip moves.
 */
export function countQualifyingHours(
  hours: HourlyConditions[],
  minQuality: Quality,
  minTempF: number,
): number {
  return hours.filter((h) => qualityOf(h) >= minQuality && h.tempF >= minTempF).length;
}
