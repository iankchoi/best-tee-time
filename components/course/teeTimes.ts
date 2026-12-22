import { holesBeforeDark } from '../../lib/daylight/holes';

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

/**
 * Builds the day's tee-time grid for one course. Every slot reports how
 * many holes it can finish before civil twilight ends; the latest slot
 * that still finishes the whole round is flagged `bestLight` (there may
 * be none, e.g. a very short winter day, in which case no slot is
 * flagged). Slots with zero playable holes are dropped — nobody would
 * pick a tee time that can't play even one hole.
 */
export function buildTeeTimes(dateStr: string, civilTwilightEnd: Date, courseHoles: number): TeeSlot[] {
  const endMinutes = civilTwilightEnd.getHours() * 60 + civilTwilightEnd.getMinutes();

  // "A round" tops out at 18 — holesBeforeDark itself is scaled and
  // clamped to that range (see its own doc comment). A couple of
  // seeded directory entries list 36 holes (two 18s sharing one
  // listing); without this cap no tee time could ever be flagged as
  // finishing "the round" at such a course, because 36 is simply
  // unreachable before dark.
  const roundHoles = Math.min(courseHoles, 18);

  const raw: { time: Date; holes: number }[] = [];
  for (let m = TEE_START_HOUR * 60; m <= endMinutes; m += SLOT_INTERVAL_MINUTES) {
    const time = slotTime(dateStr, m);
    const holes = Math.min(roundHoles, holesBeforeDark(time, civilTwilightEnd));
    if (holes > 0) raw.push({ time, holes });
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
