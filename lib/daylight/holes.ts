export const PACE_MINUTES_PER_18 = 255;

/**
 * How many holes can be completed, starting at teeTime, before civil
 * twilight ends. Pace is linear (minutes per hole = paceMinutesPer18 / 18),
 * the result is floored to whole holes, and clamped to the 0-18 range a
 * round actually has.
 */
export function holesBeforeDark(
  teeTime: Date,
  civilTwilightEnd: Date,
  paceMinutesPer18: number = PACE_MINUTES_PER_18,
): number {
  const minutesAvailable = (civilTwilightEnd.getTime() - teeTime.getTime()) / 60000;
  const minutesPerHole = paceMinutesPer18 / 18;
  const holes = Math.floor(minutesAvailable / minutesPerHole);

  return Math.min(18, Math.max(0, holes));
}
