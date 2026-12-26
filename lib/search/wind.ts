import type { HourlyConditions } from '../weather/types';

/**
 * Above this, the hour is not golf.
 *
 * Deliberately conservative: the job is to remove the handful of hours
 * nobody would play, not to second-guess a golfer who does not mind a
 * breeze. Tune it against real days rather than theory.
 */
export const UNPLAYABLE_WIND_MPH = 30;

/**
 * Whether an hour's wind leaves it playable.
 *
 * This is an **exclusion**, not a grade, and the distinction matters.
 * `Quality` runs 0 to 3 with 0 as the floor, and the conditions chip's
 * loosest setting accepts quality 0 — so a "a gale is unplayable" rule
 * written as a band would be switched off by exactly the golfer most
 * likely to need it. An hour removed from the playable day cannot be
 * argued back in by a setting, the same way an hour after dark cannot.
 */
export function isWindPlayable(hour: HourlyConditions): boolean {
  return hour.windMph <= UNPLAYABLE_WIND_MPH;
}
