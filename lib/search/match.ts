import type { Quality } from './quality';
import { bestFitWindow, countQualifyingHours, type FitWindow } from './fit-window';
import type { ScoredCourse, SortKey } from './sort';

/**
 * What the golfer asked for. Everything here is a threshold on figures
 * the row already carries — never a score, and never a judgment the app
 * makes on its own.
 */
export type Filters = {
  minQuality: Quality;
  minTempF: number;
  maxMiles: number;
};

/**
 * - `fits` — the course matched what was asked.
 * - `does-not-fit` — the weather or the distance rules it out.
 * - `unknown` — there is no forecast to judge by. Not the same thing,
 *   and kept apart deliberately: the day picker offers three weeks but
 *   forecasts run one, so treating "don't know" as "doesn't fit" would
 *   empty the screen for any search more than a week out.
 */
export type Verdict = 'fits' | 'does-not-fit' | 'unknown';

export type MatchedRow = ScoredCourse & {
  fit: FitWindow | null;
  qualifyingHours: number;
  verdict: Verdict;
};

/**
 * Re-decides one course against the filters currently on screen.
 *
 * The row arrives carrying the server's verdict, reached under whatever
 * filters the search was run with. This recomputes it from the hours on
 * the row, which is what lets a chip change land instantly instead of
 * going back to the server.
 */
export function matchRow(row: ScoredCourse, filters: Filters): MatchedRow {
  // Distance first: a course too far away is out whatever its weather,
  // including when its weather is unknown.
  if (row.miles > filters.maxMiles) {
    return { ...row, fit: null, qualifyingHours: 0, verdict: 'does-not-fit' };
  }

  if (row.status !== 'ok') {
    return { ...row, fit: null, qualifyingHours: 0, verdict: 'unknown' };
  }

  const fit = bestFitWindow(row.playableHours, filters.minQuality, filters.minTempF);
  const qualifyingHours = countQualifyingHours(
    row.playableHours,
    filters.minQuality,
    filters.minTempF,
  );

  return {
    ...row,
    fit,
    qualifyingHours,
    verdict: qualifyingHours > 0 ? 'fits' : 'does-not-fit',
  };
}

/** The three groups the results screen shows, in the order it shows them. */
export function partition(
  rows: ScoredCourse[],
  filters: Filters,
): { fits: MatchedRow[]; doesNotFit: MatchedRow[]; unknown: MatchedRow[] } {
  const fits: MatchedRow[] = [];
  const doesNotFit: MatchedRow[] = [];
  const unknown: MatchedRow[] = [];

  for (const row of rows) {
    const matched = matchRow(row, filters);
    if (matched.verdict === 'fits') fits.push(matched);
    else if (matched.verdict === 'unknown') unknown.push(matched);
    else doesNotFit.push(matched);
  }

  return { fits, doesNotFit, unknown };
}

/**
 * Orders matched rows by the key the golfer chose.
 *
 * Has to happen here, after `matchRow`, rather than on the server: the
 * server's hour count was computed under whatever filters the search ran
 * with, and chips no longer refetch. Sorting on the server's figure
 * froze the order — a course that gained hours when the conditions were
 * loosened stayed where it was, with a card that said otherwise.
 *
 * Ties break on distance, matching the server's own rule.
 */
export function sortMatched(rows: MatchedRow[], key: SortKey): MatchedRow[] {
  const byDistance = (a: MatchedRow, b: MatchedRow) => a.miles - b.miles;

  return [...rows].sort((a, b) => {
    switch (key) {
      case 'hours':
        return b.qualifyingHours - a.qualifyingHours || byDistance(a, b);
      case 'temperature':
        return (b.forecast?.highF ?? -Infinity) - (a.forecast?.highF ?? -Infinity) || byDistance(a, b);
      case 'rating':
        return (b.course.rating ?? -Infinity) - (a.course.rating ?? -Infinity) || byDistance(a, b);
      default:
        return byDistance(a, b);
    }
  });
}
