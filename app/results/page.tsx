import { DEFAULT_PREFS } from '../../components/wizard/prefs';
import { ResultsView, type ResultsPrefs } from '../../components/results/ResultsView';
import { ensureDb } from '../../lib/db/connect';
import { search } from '../api/search/search';

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Builds a ResultsPrefs from the query string SearchWizard's
 * `prefsToQuery` produces. Anything missing or malformed (a stale
 * bookmark, a hand-typed URL) falls back field-by-field to
 * `DEFAULT_PREFS` rather than failing the page — this screen only ever
 * reads these values, it never trusts them blindly.
 */
function parsePrefs(params: SearchParams): ResultsPrefs {
  const lat = Number(first(params.lat));
  const lon = Number(first(params.lon));
  const radiusMiles = Number(first(params.radiusMiles));
  const minQuality = Number(first(params.minQuality));
  const minTempF = Number(first(params.minTempF));
  const date = first(params.date);
  const holes = Number(first(params.holes));
  const players = Number(first(params.players));

  return {
    origin: {
      lat: Number.isFinite(lat) ? lat : DEFAULT_PREFS.origin.lat,
      lon: Number.isFinite(lon) ? lon : DEFAULT_PREFS.origin.lon,
      label: first(params.label) ?? '',
    },
    radiusMiles: Number.isFinite(radiusMiles) ? radiusMiles : DEFAULT_PREFS.radiusMiles,
    date: date ?? DEFAULT_PREFS.date,
    minQuality: (Number.isFinite(minQuality)
      ? minQuality
      : DEFAULT_PREFS.minQuality) as ResultsPrefs['minQuality'],
    minTempF: Number.isFinite(minTempF) ? minTempF : DEFAULT_PREFS.minTempF,
    // The wizard's "who" step asks 9 or 18; anything else (missing,
    // malformed, a stale bookmark) falls back to DEFAULT_PREFS.holes,
    // the same per-field discipline every other value above follows.
    // See A4 in the fix-wave report — this is what lets CourseCard
    // forward the golfer's actual answer to /course/[id].
    holes: holes === 9 ? 9 : DEFAULT_PREFS.holes,
    // Same discipline for the group size, carried through for the same
    // reason: the course page records it on a round and has no other
    // way to learn what the wizard was told.
    players: ([1, 2, 3, 4] as const).includes(players as 1 | 2 | 3 | 4)
      ? (players as 1 | 2 | 3 | 4)
      : DEFAULT_PREFS.players,
  };
}

type Props = {
  searchParams: Promise<SearchParams>;
};

/**
 * Entry point for /results. A Server Component so the first paint
 * already has data: it calls `search()` directly rather than fetching
 * `/api/search` over HTTP, since it's already running on the same
 * server that route would run on. Every later chip or sort change
 * happens client-side inside ResultsView, which does go over HTTP —
 * by then the code is running in the browser, not here.
 */
export default async function ResultsPage({ searchParams }: Props) {
  const params = await searchParams;
  const prefs = parsePrefs(params);

  ensureDb();
  const data = await search(prefs);

  return <ResultsView initialPrefs={prefs} initialData={data} />;
}
