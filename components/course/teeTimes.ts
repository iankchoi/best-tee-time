import { holesBeforeDark } from '../../lib/daylight/holes';
import { qualityOf, type Quality } from '../../lib/search/quality';
import type { HourlyConditions } from '../../lib/weather/types';

export type TeeSlot = {
  time: Date;
  /** Holes the round could complete before civil twilight ends, clamped
   * to the number of holes this course actually has, capped at 18 — a
   * round itself tops out there even if the course lists more (see
   * buildTeeTimes). */
  holes: number;
  /** The single latest slot that still completes the whole round in the
   * light. Not the prettiest sunset — that's the sunset note's job. */
  bestLight: boolean;
  /** This slot's hour's temperature, or null when no forecast hour was
   * available (no forecast at all, or an hour past what the provider
   * returned) — see `options.forecastHours` on `buildTeeTimes`. */
  tempF: number | null;
  /** True when this slot's hour fails the search's own quality or
   * temperature floor. Filters mark tee times rather than hiding the
   * course entirely (see B2 in the fix-wave report / the spec's "the
   * cold starts dim and the warm afternoon stays visible") — a slot
   * with no forecast hour at all is never dimmed, since there's nothing
   * to judge it against. */
  dim: boolean;
};

/**
 * Tee times here are generated for this plan rather than read from a
 * live tee sheet — plan 2 replaces this with real availability. Slots
 * run every half hour from TEE_START_HOUR through the last minute that
 * still leaves at least one playable hole before dark.
 */
const TEE_START_HOUR = 7;
const SLOT_INTERVAL_MINUTES = 40;

function slotTime(dateStr: string, minutesFromMidnight: number): Date {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year, month - 1, day, 0, minutesFromMidnight);
}

/** True when `now` falls on the same local calendar day `dateStr` names. */
function isToday(dateStr: string, now: Date): boolean {
  const [year, month, day] = dateStr.split('-').map(Number);
  return now.getFullYear() === year && now.getMonth() === month - 1 && now.getDate() === day;
}

/**
 * The first slot-grid minute to offer: TEE_START_HOUR on any day other
 * than today, or the next slot boundary at-or-after the current time
 * when `dateStr` is today (see A1 in the fix-wave report — without
 * this, a search made this afternoon still opened its tee sheet at
 * 7am, hours after that time had passed).
 */
function startMinutesFor(dateStr: string, now: Date | undefined): number {
  const base = TEE_START_HOUR * 60;
  if (!now || !isToday(dateStr, now)) return base;

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  if (nowMinutes <= base) return base;

  const stepsPast = Math.ceil((nowMinutes - base) / SLOT_INTERVAL_MINUTES);
  return base + stepsPast * SLOT_INTERVAL_MINUTES;
}

export type BuildTeeTimesOptions = {
  /** The current moment, used only to floor the first slot when
   * `dateStr` is today. Omit (or leave undefined) for any other day —
   * defaults to not flooring at all, matching this function's
   * pre-A1 behaviour. */
  now?: Date;
  /** This course's forecast hours, used to show each slot's own
   * temperature and to decide whether it's dimmed (see B2). Omit when
   * no forecast is available — every slot's `tempF` is then null and
   * none are dimmed, since there's nothing to judge them against. */
  forecastHours?: HourlyConditions[];
  /** The search's own condition floor. Defaults to 0 (anything
   * playable), matching "nothing is ever dimmed" when the caller
   * doesn't have a real threshold to pass. */
  minQuality?: Quality;
  /** The search's own temperature floor, in °F. Defaults to -Infinity
   * (nothing is ever too cold), for the same reason as `minQuality`. */
  minTempF?: number;
};

/**
 * Builds the day's tee-time grid for one course. Every slot reports how
 * many holes it can finish before civil twilight ends; the latest slot
 * that still finishes the whole round is flagged `bestLight` (there may
 * be none, e.g. a very short winter day, in which case no slot is
 * flagged). Slots with zero playable holes are dropped — nobody would
 * pick a tee time that can't play even one hole. Slots before `now`
 * (when `dateStr` is today) are dropped the same way — see
 * `startMinutesFor`.
 */
export function buildTeeTimes(
  dateStr: string,
  civilTwilightEnd: Date,
  courseHoles: number,
  options: BuildTeeTimesOptions = {},
): TeeSlot[] {
  const { now, forecastHours = [], minQuality = 0 as Quality, minTempF = -Infinity } = options;
  const endMinutes = civilTwilightEnd.getHours() * 60 + civilTwilightEnd.getMinutes();
  const startMinutes = startMinutesFor(dateStr, now);

  // "A round" tops out at 18 — holesBeforeDark itself is scaled and
  // clamped to that range (see its own doc comment). A couple of
  // seeded directory entries list 36 holes (two 18s sharing one
  // listing); without this cap no tee time could ever be flagged as
  // finishing "the round" at such a course, because 36 is simply
  // unreachable before dark.
  const roundHoles = Math.min(courseHoles, 18);

  const hoursByHour = new Map(forecastHours.map((h) => [h.hour, h]));

  const raw: { time: Date; holes: number; tempF: number | null; dim: boolean }[] = [];
  for (let m = startMinutes; m <= endMinutes; m += SLOT_INTERVAL_MINUTES) {
    const time = slotTime(dateStr, m);
    const holes = Math.min(roundHoles, holesBeforeDark(time, civilTwilightEnd));
    if (holes <= 0) continue;

    const conditions = hoursByHour.get(time.getHours());
    const tempF = conditions ? conditions.tempF : null;
    const dim = conditions ? !(qualityOf(conditions) >= minQuality && conditions.tempF >= minTempF) : false;
    raw.push({ time, holes, tempF, dim });
  }

  // The last index (in chronological/DOM order) where the slot still
  // completes the whole round — not the first, and not just "the last
  // slot overall", which might not finish the round at all.
  const lastFullRoundIndex = raw.reduce(
    (best, slot, i) => (slot.holes === roundHoles ? i : best),
    -1,
  );

  return raw.map((slot, i) => ({ ...slot, bestLight: i === lastFullRoundIndex }));
}

/** Formats a Date as a bare clock time like "7am" or "2:20pm" — the
 * on-the-hour case drops the ":00" the way people actually say it. */
export function formatClockTime(d: Date): string {
  const h24 = d.getHours();
  const period = h24 < 12 ? 'am' : 'pm';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const minutes = d.getMinutes();
  return minutes === 0 ? `${h12}${period}` : `${h12}:${String(minutes).padStart(2, '0')}${period}`;
}
