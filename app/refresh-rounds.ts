import { ensureDb } from '../lib/db/connect';
import { courseById } from '../lib/courses/directory';
import { updateAlert, upcomingRounds } from '../lib/rounds/store';
import type { Round } from '../lib/rounds/types';
import { detectChanges, rainCleared, type RoundChange } from '../lib/rounds/watch';
import type { DayForecast } from '../lib/weather/types';
import { fetchDayForecast } from '../lib/weather/open-meteo';

function parseForecast(json: string | null): DayForecast | null {
  if (json === null) return null;
  try {
    return JSON.parse(json) as DayForecast;
  } catch {
    // A baseline we cannot read is a baseline we do not have. Better to
    // say nothing than to compare against half a forecast.
    return null;
  }
}

function parseChange(json: string | null): RoundChange | null {
  if (json === null) return null;
  try {
    return JSON.parse(json) as RoundChange;
  } catch {
    return null;
  }
}

/**
 * Decides what the home screen says about one round, and what the
 * database should remember about it.
 *
 * This is where the spec's alert lifecycle lives, and the whole reason
 * the row stores the change itself rather than a flag:
 *
 * - `none` → raise whatever was found.
 * - `raised` → keep raising it; the golfer hasn't acknowledged it yet,
 *   and rain still in the forecast is still true on the second look.
 * - `dismissed` → stay quiet for *that* change and speak for any other.
 *   Dismissing re-arms the round rather than muting it.
 *
 * Clearing is the exception to "raised keeps raising": it is news, not a
 * condition, so it is said once and then the round goes quiet. It
 * reaches here two ways — reported by `detectChanges` when the round was
 * booked in the rain, or synthesised by `rainCleared` when rain appeared
 * after booking and has since gone, which `detectChanges` cannot see
 * because the baseline it compares against was dry all along.
 */
function verdict(
  round: Round,
  found: RoundChange[],
  current: DayForecast,
): { show: RoundChange | null; state: Round['alertState']; json: string | null } {
  const previous = parseChange(round.alertJson);

  // Dismissing re-arms for a *different* change rather than muting the
  // round, so the dismissed kind is skipped and the next one down is
  // still heard. Rain outranks temperature, but a golfer who has already
  // read about the rain must not be kept from hearing the cold.
  const dismissedKind = round.alertState === 'dismissed' ? previous?.kind : undefined;
  let candidate = found.find((change) => change.kind !== dismissedKind) ?? null;

  // Clearing is news, not a condition. Rain still in the forecast is
  // worth repeating because it is still true on the second look; rain
  // that has gone is worth exactly one sentence.
  if (candidate?.kind === 'rain-cleared' && previous?.kind === 'rain-cleared') {
    candidate =
      found.find(
        (change) => change.kind !== 'rain-cleared' && change.kind !== dismissedKind,
      ) ?? null;
  }

  if (candidate) {
    return { show: candidate, state: 'raised', json: JSON.stringify(candidate) };
  }

  // Nothing to raise. If rain had appeared and is now gone, that is the
  // one sentence the spec asks for — said here and not again, because
  // the next pass sees `rain-cleared` rather than `rain-appeared` on the
  // row and falls through to silence.
  if (previous?.kind === 'rain-appeared') {
    const cleared = rainCleared(round, current);
    if (cleared) return { show: cleared, state: 'none', json: JSON.stringify(cleared) };
  }

  // Quiet. A dismissal survives as long as the change it dismissed is
  // still there — clearing the state would re-raise the very thing the
  // golfer just waved away. The last thing said stays on the row either
  // way: it is what stops a clearing being repeated, and what a later
  // dismissal is measured against.
  const stillDismissed =
    round.alertState === 'dismissed' && found.some((change) => change.kind === previous?.kind);

  return {
    show: null,
    state: stillDismissed ? 'dismissed' : 'none',
    json: round.alertJson,
  };
}

/**
 * One watcher pass over the rounds still to be played: fetch each one's
 * current forecast, compare it against the forecast recorded when it was
 * booked, and persist the verdict.
 *
 * Runs on page load rather than on a schedule. The author chose in-site
 * alerts, so an alert is only ever *seen* when this page is opened — a
 * background job would surface nothing sooner and would add a daemon to
 * keep alive.
 *
 * Two things never cost a forecast call: a round whose day has passed,
 * and a round whose course has left the directory (there are no
 * coordinates to ask about). Both are still returned, the first because
 * `upcomingRounds` already excludes it and the second so the home screen
 * can decide what to do with it.
 *
 * When the provider cannot be reached, nothing is written and whatever
 * was already raised stays raised. An outage is the absence of news, and
 * silently clearing a standing rain alert because the network blipped
 * would be the worst possible reading of it.
 */
export async function refreshRounds(today: string): Promise<{
  rounds: Round[];
  changes: Record<number, RoundChange>;
  highs: Record<number, number>;
}> {
  ensureDb();

  const rounds = upcomingRounds(today);
  const changes: Record<number, RoundChange> = {};
  // The current high per round. The forecast is already in hand here, and
  // the alternative — letting the card read its own baseline — puts the
  // weather at booking next to an alert about the weather now.
  const highs: Record<number, number> = {};

  for (const round of rounds) {
    const course = courseById(round.courseId);
    if (!course) continue;

    const result = await fetchDayForecast(course, round.date);

    if (result.status !== 'ok') {
      // Nothing learned. Leave the stored state alone, and keep showing
      // whatever it already says.
      const standing = parseChange(round.alertJson);
      if (round.alertState === 'raised' && standing) changes[round.id] = standing;
      continue;
    }

    highs[round.id] = result.forecast.highF;

    const found = detectChanges(round, parseForecast(round.baselineJson), result.forecast);
    const { show, state, json } = verdict(round, found, result.forecast);

    if (state !== round.alertState || json !== round.alertJson) {
      updateAlert(round.id, state, json);
    }
    if (show) changes[round.id] = show;
  }

  return { rounds, changes, highs };
}
