import type { HourlyConditions } from '../../lib/weather/types';
import { qualityOf, type Quality } from '../../lib/search/quality';
import { bestFitWindow } from '../../lib/search/fit-window';

export type HourCell = {
  /** 0-23, local. */
  hour: number;
  /** "9am", "noon", "7pm". */
  label: string;
  tempF: number;
  quality: Quality;
  windMph: number;
  /** Meets the conditions and temperature the golfer asked for. */
  qualifies: boolean;
  /**
   * Part of the longest unbroken qualifying run — the window the search
   * itself was decided on. An hour can qualify without being in it, when
   * the good weather comes in two patches.
   */
  inBestRun: boolean;
};

export function labelFor(hour: number): string {
  const h = hour % 24;
  if (h === 0) return 'midnight';
  if (h === 12) return 'noon';
  return `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? 'am' : 'pm'}`;
}

/**
 * The day, hour by hour, as the course page draws it.
 *
 * The hours arrive already trimmed — daylight and calm air were applied
 * by the search, and the past is gone when the day is today — so this
 * does not re-derive any of that. What it adds is the reading: each
 * hour's own figures, whether it meets what was asked, and which hours
 * form the run being searched on.
 *
 * The run comes from `bestFitWindow` rather than being recomputed here,
 * so the strip and the course card can never disagree about which
 * window is the good one.
 */
export function buildHourStrip(
  hours: HourlyConditions[],
  minQuality: Quality,
  minTempF: number,
): HourCell[] {
  const window = bestFitWindow(hours, minQuality, minTempF);

  return hours.map((h) => ({
    hour: h.hour,
    label: labelFor(h.hour),
    tempF: h.tempF,
    quality: qualityOf(h),
    windMph: h.windMph,
    qualifies: qualityOf(h) >= minQuality && h.tempF >= minTempF,
    inBestRun: window !== null && h.hour >= window.fromHour && h.hour < window.toHour,
  }));
}
