import type { LatLon } from '../courses/types';
import type { HourlyConditions } from '../weather/types';

/**
 * High-cloud structure — the thing that actually paints a sunset — is not
 * something forecast models resolve reliably past about two days out.
 * Past this horizon the honest answer is "don't know", never a guess.
 */
export const SUNSET_HORIZON_DAYS = 2;

/**
 * Distances west of the viewer, in kilometres, sampled to check whether
 * the light has a clear path to travel in along the horizon. At sunset
 * the sun is low enough that its light arrives nearly horizontally,
 * crossing a hundred-odd kilometres of atmosphere to the west before it
 * reaches the viewer — these three offsets span that approach.
 */
export const WEST_SAMPLE_OFFSETS_KM = [60, 120, 180];

export type SunsetCall =
  | { known: false; reason: 'too-far-out' | 'unavailable' }
  | { known: true; good: boolean; note: string };

/**
 * A score at or above this is called a good sunset. Chosen to match the
 * "scores well" test case: strong mid/high cloud overhead with a clear
 * western horizon lands comfortably above it, while an overcast west or
 * a featureless clear sky both land well below.
 */
const GOOD_SCORE_THRESHOLD = 60;

/**
 * Below this, the western horizon (or lack of anything to catch light)
 * is treated as having killed the sunset outright, not just made it
 * mediocre.
 */
const POOR_SCORE_THRESHOLD = 25;

const KM_PER_DEGREE_LONGITUDE_AT_EQUATOR = 111.32;

/**
 * Every evening sky has some residual color at the horizon even with
 * nothing overhead to catch light — this is the floor a totally clear
 * sky settles to. It is deliberately low: clear-everywhere is
 * unremarkable, not a highlight.
 */
const BASELINE_GLOW_SCORE = 15;

/**
 * Mid and high cloud overhead is the canvas the light paints on; both
 * layers are weighted equally here since either can carry color.
 */
const LOCAL_CATCH_WEIGHT = 0.6;

/**
 * Low cloud overhead sits between the viewer and the sky and flattens
 * it rather than lighting up, so it is penalised rather than rewarded.
 * The weight is lighter than the catch weight because a little low
 * cloud rarely ruins the view the way an overcast western horizon does.
 */
const LOCAL_LOW_CLOUD_PENALTY_WEIGHT = 0.3;

/**
 * Three points strung out to the west of `at`, at the same latitude,
 * spaced by `WEST_SAMPLE_OFFSETS_KM`. Longitude degrees shrink toward
 * the poles, so the km-to-degree conversion is scaled by the cosine of
 * latitude.
 */
export function westSamplePoints(at: LatLon): LatLon[] {
  const latRadians = (at.lat * Math.PI) / 180;
  const kmPerDegreeLongitude = KM_PER_DEGREE_LONGITUDE_AT_EQUATOR * Math.cos(latRadians);

  return WEST_SAMPLE_OFFSETS_KM.map((offsetKm) => ({
    lat: at.lat,
    lon: at.lon - offsetKm / kmPerDegreeLongitude,
  }));
}

/** How much of the local sky overhead is set up to catch and hold color. */
function localCatchScore(local: HourlyConditions): number {
  const catchBonus = LOCAL_CATCH_WEIGHT * (local.cloudMid + local.cloudHigh);
  const lowCloudPenalty = LOCAL_LOW_CLOUD_PENALTY_WEIGHT * local.cloudLow;
  return BASELINE_GLOW_SCORE + catchBonus - lowCloudPenalty;
}

/**
 * Fraction (0-1) of the western light path that is clear, averaged
 * across the sample points and across all three cloud layers at each
 * one. Unlike the local sky, every layer counts equally here: the light
 * is travelling nearly horizontally, so cloud at any altitude along the
 * path can block it, not just the low layer.
 *
 * `west` is legally allowed to be empty per `scoreSunset`'s signature,
 * which this function cannot refuse (it has no "unknown" to return) — an
 * empty array produces `NaN` here via 0/0, which then propagates through
 * `scoreSunset` unclamped. That is intentional: `sunsetCall` is the
 * boundary responsible for turning a non-finite score into "don't know"
 * rather than this pure helper faking a plausible-looking number.
 */
function westClearFraction(west: HourlyConditions[]): number {
  const opacities = west.map((w) => (w.cloudLow + w.cloudMid + w.cloudHigh) / 3);
  const meanOpacity = opacities.reduce((sum, o) => sum + o, 0) / opacities.length;
  return 1 - meanOpacity / 100;
}

/**
 * A pure function of one evening's local sky and the sky at the western
 * sample points. Local mid/high cloud is what the light can paint;
 * clearness to the west is what lets the light arrive at all, so it
 * gates the local score multiplicatively rather than just adding to it
 * — a spectacular local sky behind a socked-in western horizon is not a
 * so-so sunset, it is no sunset.
 */
export function scoreSunset(local: HourlyConditions, west: HourlyConditions[]): number {
  const raw = localCatchScore(local) * westClearFraction(west);
  return Math.max(0, Math.min(100, raw));
}

/**
 * Turns a score into a yes/no call plus a human note. A number alone
 * implies more precision than the underlying physics supports, so the
 * only things exposed outward are a boolean and an explanation.
 *
 * `dayPhrase` names the evening the note is actually about — "tonight",
 * "tomorrow evening", or a weekday's name — so a search for a day other
 * than today doesn't produce a note that silently claims to be about
 * tonight (see the spec's "the sunset note describes the selected play
 * day, not tonight"). It defaults to "tonight" only so existing
 * two-argument call sites (and this module's own tests, which mostly
 * exercise the known/unknown boundary rather than the note's wording)
 * keep compiling and passing; every real caller should pass the day the
 * search is actually for.
 */
export function sunsetCall(score: number | null, daysAhead: number, dayPhrase = 'tonight'): SunsetCall {
  if (daysAhead > SUNSET_HORIZON_DAYS) {
    return { known: false, reason: 'too-far-out' };
  }
  // A null score means the caller couldn't get a forecast. A non-finite
  // score (e.g. NaN from scoreSunset being handed an empty `west` array)
  // means the same thing in practice: there was no usable west-sample
  // data to score. scoreSunset's signature returns a plain number, so it
  // cannot itself express "unknown" — this is the boundary where that
  // degenerate case is caught and treated identically to null, so a
  // malformed input produces "don't know" rather than a confident-looking
  // but meaningless call.
  if (score === null || !Number.isFinite(score)) {
    return { known: false, reason: 'unavailable' };
  }

  if (score >= GOOD_SCORE_THRESHOLD) {
    return {
      known: true,
      good: true,
      note: `Cloud overhead with a clear path to the west — good odds of a colorful sunset ${dayPhrase}.`,
    };
  }

  if (score < POOR_SCORE_THRESHOLD) {
    return {
      known: true,
      good: false,
      note: `Little chance of color ${dayPhrase} — the western horizon looks blocked or the sky too bare to catch light.`,
    };
  }

  return {
    known: true,
    good: false,
    note: `A so-so sunset is more likely than a vivid one ${dayPhrase}.`,
  };
}
