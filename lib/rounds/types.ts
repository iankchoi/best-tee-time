/**
 * A round as the golfer describes it: where, when, how many of us, how
 * far round. Split out from `Round` because the course page builds
 * calendar links from a slot that has been picked but not yet recorded —
 * at that moment there is no row and no id, and nothing should pretend
 * otherwise.
 */
export type RoundEvent = {
  courseId: string;
  /** YYYY-MM-DD, local calendar date. Sorts lexicographically, which the store relies on. */
  date: string;
  /** HH:MM, 24-hour local time. */
  teeTime: string;
  players: 1 | 2 | 3 | 4;
  holes: 9 | 18;
};

/**
 * A round on record, with everything the watcher needs to decide whether
 * to speak. `baselineJson` is the forecast as it stood when the round was
 * booked and is never rewritten — a baseline that drifted toward the
 * latest forecast would make every change look like no change. It is null
 * when nothing was knowable at booking time, which the watcher reads as
 * "nothing to compare against" rather than "no change".
 */
export type Round = RoundEvent & {
  id: number;
  /** ISO 8601. */
  bookedAt: string;
  baselineJson: string | null;
  alertState: 'none' | 'raised' | 'dismissed';
  /**
   * The change currently raised, or the one most recently dismissed. Held
   * as the change rather than a flag so that dismissing can re-arm the
   * round for a *different* change without re-raising the same one.
   */
  alertJson: string | null;
};
