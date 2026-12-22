import type { HourlyConditions } from '../weather/types';

/** 0 wet or cold, 1 marginal, 2 good, 3 ideal. */
export type Quality = 0 | 1 | 2 | 3;

/**
 * Above this percent chance of precipitation, call the hour rain and
 * nothing else about it matters. Precipitation probability dominates:
 * it is checked before cloud cover, and a rainy hour cannot climb out
 * of band 0 by being otherwise clear.
 */
const RAIN_PROBABILITY_THRESHOLD = 30;

/**
 * Total cloud cover, weighted toward the low layer: low cloud sits
 * between the golfer and the sun and flattens the sky the most, high
 * cirrus the least.
 */
function totalCloudCover(h: HourlyConditions): number {
  return 0.5 * h.cloudLow + 0.3 * h.cloudMid + 0.2 * h.cloudHigh;
}

const CLOUD_IDEAL_MAX = 20;
const CLOUD_GOOD_MAX = 50;

/**
 * Quality is a pure function of one hour's precipitation and cloud
 * cover. Temperature is deliberately excluded here: it is a per-search
 * floor applied by bestFitWindow, not an intrinsic property of the hour.
 */
export function qualityOf(h: HourlyConditions): Quality {
  if (h.precipProbability > RAIN_PROBABILITY_THRESHOLD) return 0;

  const cloud = totalCloudCover(h);
  if (cloud <= CLOUD_IDEAL_MAX) return 3;
  if (cloud <= CLOUD_GOOD_MAX) return 2;
  return 1;
}
