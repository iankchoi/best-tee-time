import { ensureDb } from '../lib/db/connect';
import { courseById } from '../lib/courses/directory';
import { updateAlert, upcomingRounds } from '../lib/rounds/store';
import type { Round } from '../lib/rounds/types';
import { detectChange, type RoundChange } from '../lib/rounds/watch';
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
 * The three states are the spec's alert lifecycle, and the whole point
 * of storing the change rather than a flag:
 *
 * - `none` → raise whatever was found.
 * - `raised` → keep raising it; the golfer hasn't acknowledged it yet.
 * - `dismissed` → stay quiet for *that* change, and speak again for a
 *   different one. Dismissing re-arms the round rather than muting it.
 *
 * A round whose change has gone away returns to `none`, which is what
 * lets "clearing is said once" work: the clearing itself is a change and
 * gets raised, and once it too has passed there is nothing left to say.
 */
function verdict(
  round: Round,
  found: RoundChange | null,
): { show: RoundChange | null; state: Round['alertState']; json: string | null } {
  if (found === null) {
    return { show: null, state: 'none', json: null };
  }

  const previous = parseChange(round.alertJson);
  const sameAsDismissed = round.alertState === 'dismissed' && previous?.kind === found.kind;

  if (sameAsDismissed) {
    return { show: null, state: 'dismissed', json: round.alertJson };
  }

  return { show: found, state: 'raised', json: JSON.stringify(found) };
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
}> {
  ensureDb();

  const rounds = upcomingRounds(today);
  const changes: Record<number, RoundChange> = {};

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

    const found = detectChange(round, parseForecast(round.baselineJson), result.forecast);
    const { show, state, json } = verdict(round, found);

    if (state !== round.alertState || json !== round.alertJson) {
      updateAlert(round.id, state, json);
    }
    if (show) changes[round.id] = show;
  }

  return { rounds, changes };
}
