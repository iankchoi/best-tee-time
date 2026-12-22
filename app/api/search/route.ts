import { NextRequest, NextResponse } from 'next/server';
import type { Quality } from '../../../lib/search/quality';
import type { SortKey } from '../../../lib/search/sort';
import { ensureDb } from '../../../lib/db/connect';
import { search, type SearchPrefs } from './search';

const SORT_KEYS: SortKey[] = ['distance', 'hours', 'temperature', 'rating'];

function isSortKey(value: string | null): value is SortKey {
  return value !== null && (SORT_KEYS as string[]).includes(value);
}

const QUALITY_VALUES: Quality[] = [0, 1, 2, 3];

function isQuality(value: number): value is Quality {
  return (QUALITY_VALUES as number[]).includes(value);
}

/**
 * Parses one required numeric query param. Deliberately distinct from
 * `!Number.isFinite(Number(params.get(key)))`: `Number(null)` is `0`,
 * and `0` is finite, so a param that was never supplied at all used to
 * parse as the number zero rather than being rejected — e.g. a missing
 * `lat`/`lon` silently became an origin at (0°, 0°) in the Gulf of
 * Guinea instead of a 400 (see A2 in the fix-wave report). Checking for
 * `null` first closes that gap; `Number.isFinite` still catches a
 * present-but-garbage value like `?lat=abc`.
 */
function parseRequiredNumber(params: URLSearchParams, key: string): number | null {
  const raw = params.get(key);
  if (raw === null) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/**
 * Parses the same query-string shape `components/wizard/prefs.ts`'s
 * `prefsToQuery` produces (plus an optional `sort`, which the wizard
 * never sets — only the results screen's sort control does) into the
 * minimal set of fields `search` actually needs. `players` and `holes`
 * are accepted on the wire but ignored here: nothing in this plan's
 * search filters on them yet.
 */
function parsePrefs(params: URLSearchParams): SearchPrefs | null {
  const lat = parseRequiredNumber(params, 'lat');
  const lon = parseRequiredNumber(params, 'lon');
  const radiusMiles = parseRequiredNumber(params, 'radiusMiles');
  const date = params.get('date');
  const minQuality = parseRequiredNumber(params, 'minQuality');
  const minTempF = parseRequiredNumber(params, 'minTempF');

  if (
    lat === null ||
    lon === null ||
    radiusMiles === null ||
    !date ||
    minQuality === null ||
    !isQuality(minQuality) ||
    minTempF === null
  ) {
    return null;
  }

  return {
    origin: { lat, lon },
    radiusMiles,
    date,
    minQuality,
    minTempF,
  };
}

export async function GET(request: NextRequest): Promise<Response> {
  const prefs = parsePrefs(request.nextUrl.searchParams);
  if (!prefs) {
    return new Response(null, { status: 400 });
  }

  const sortParam = request.nextUrl.searchParams.get('sort');
  const sortKey: SortKey = isSortKey(sortParam) ? sortParam : 'distance';

  ensureDb();
  const result = await search(prefs, sortKey);
  return NextResponse.json(result);
}
