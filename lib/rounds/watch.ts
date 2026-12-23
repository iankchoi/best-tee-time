import type { DayForecast, HourlyConditions } from '../weather/types';
import type { RoundEvent } from './types';
import { roundDurationSeconds } from '../calendar/ics';

/**
 * Rain probability, in percent, at which a forecast stops being a shrug
 * and becomes something a golfer would want to know about. Conservative
 * on purpose: the spec's standing anti-goal is alert fatigue, and an
 * alert that fires on a 20% chance teaches the author to ignore alerts.
 */
export const RAIN_THRESHOLD = 40;

/** Degrees Fahrenheit of movement in the day's high — roughly a jacket. */
export const TEMP_SWING_THRESHOLD = 8;

export type RoundChange =
  | { kind: 'rain-appeared'; note: string }
  | { kind: 'rain-cleared'; note: string }
  | { kind: 'colder'; note: string }
  | { kind: 'warmer'; note: string };

/**
 * The hours the round actually occupies, from tee time to tee time plus
 * pace — the same span the calendar event books. Rain at 7pm is not a
 * problem for a round that finished at ten in the morning, and reading
 * the whole day would make it one.
 *
 * The end hour is inclusive: a round finishing at 18:35 is still on the
 * course during the 18:00 hour.
 */
function roundHours(event: RoundEvent, hours: HourlyConditions[]): HourlyConditions[] {
  const [teeHour, teeMinute] = event.teeTime.split(':').map(Number);
  const startSeconds = teeHour * 3600 + teeMinute * 60;
  const endSeconds = startSeconds + roundDurationSeconds(event.holes);

  const firstHour = Math.floor(startSeconds / 3600);
  const lastHour = Math.floor(endSeconds / 3600);

  return hours.filter((h) => h.hour >= firstHour && h.hour <= lastHour);
}

function wettestHour(hours: HourlyConditions[]): number {
  return hours.reduce((worst, h) => Math.max(worst, h.precipProbability), 0);
}

/**
 * What changed for this round since it was booked, or null when nothing
 * did and nothing can be said.
 *
 * Pure: no network, no database, no clock. Three things make it return
 * null rather than a change — a missing baseline (nothing was knowable
 * when the round was booked), a missing current forecast (the provider is
 * down), and a forecast carrying no hours at all (the provider answered
 * without data). All three are the absence of information, and this
 * module's whole job is to not mistake that for the arrival of bad news.
 *
 * Exactly one change comes back. Rain outranks temperature, because a
 * round can be played cold and cannot be played in a downpour, and
 * because the home screen shows one alert per round — two competing
 * claims about the same afternoon is how an author learns to stop
 * reading them. Cloud cover and sunset quality are never a change: they
 * move constantly and nobody rebooks over them.
 */
export function detectChanges(
  event: RoundEvent,
  baseline: DayForecast | null,
  current: DayForecast | null,
): RoundChange[] {
  if (baseline === null || current === null) return [];

  const baselineHours = roundHours(event, baseline.hours);
  const currentHours = roundHours(event, current.hours);
  if (baselineHours.length === 0 || currentHours.length === 0) return [];

  const found: RoundChange[] = [];

  const was = wettestHour(baselineHours);
  const now = wettestHour(currentHours);

  if (was < RAIN_THRESHOLD && now >= RAIN_THRESHOLD) {
    found.push({
      kind: 'rain-appeared',
      note: `Rain now ${Math.round(now)}% during your round, up from ${Math.round(was)}%.`,
    });
  } else if (was >= RAIN_THRESHOLD && now < RAIN_THRESHOLD) {
    found.push({
      kind: 'rain-cleared',
      note: `Rain down to ${Math.round(now)}% during your round, from ${Math.round(was)}%.`,
    });
  }

  const swing = current.highF - baseline.highF;
  if (Math.abs(swing) >= TEMP_SWING_THRESHOLD) {
    const direction = swing < 0 ? 'colder' : 'warmer';
    found.push({
      kind: direction,
      note: `High now ${Math.round(current.highF)}°, ${Math.abs(Math.round(swing))}° ${direction} than when you booked.`,
    });
  }

  return found;
}

/**
 * The most severe change, or null. The home screen shows one alert per
 * round, and this is the one it would pick — but the caller that owns
 * the alert lifecycle reads the whole list, because a golfer who has
 * dismissed the rain still needs to hear that the temperature collapsed.
 */
export function detectChange(
  event: RoundEvent,
  baseline: DayForecast | null,
  current: DayForecast | null,
): RoundChange | null {
  return detectChanges(event, baseline, current)[0] ?? null;
}

/**
 * The sentence said once when rain that had appeared is gone again.
 *
 * Needed because the baseline is never rewritten: a round booked in dry
 * weather whose forecast turns wet and then dry again compares equal to
 * its baseline, so `detectChanges` correctly reports nothing. Silence
 * there would be wrong — the spec asks for one sentence — and only the
 * caller, which knows what was said last time, can tell that case apart
 * from a round that was never rained on at all.
 *
 * Null when the rain is in fact still there, so this can never contradict
 * a standing warning.
 */
export function rainCleared(event: RoundEvent, current: DayForecast): RoundChange | null {
  const hours = roundHours(event, current.hours);
  if (hours.length === 0) return null;

  const now = wettestHour(hours);
  if (now >= RAIN_THRESHOLD) return null;

  return {
    kind: 'rain-cleared',
    note: `Rain has dropped back to ${Math.round(now)}% during your round.`,
  };
}
