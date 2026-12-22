import { NextRequest, NextResponse } from 'next/server';
import type { Quality } from '../../../lib/search/quality';
import type { SortKey } from '../../../lib/search/sort';
import { ensureDb } from './db';
import { search, type SearchPrefs } from './search';

const SORT_KEYS: SortKey[] = ['distance', 'hours', 'temperature', 'rating'];

function isSortKey(value: string | null): value is SortKey {
  return value !== null && (SORT_KEYS as string[]).includes(value);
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
  const lat = Number(params.get('lat'));
  const lon = Number(params.get('lon'));
  const radiusMiles = Number(params.get('radiusMiles'));
  const date = params.get('date');
  const minQuality = Number(params.get('minQuality'));
  const minTempF = Number(params.get('minTempF'));

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    !Number.isFinite(radiusMiles) ||
    !date ||
    !Number.isFinite(minQuality) ||
    !Number.isFinite(minTempF)
  ) {
    return null;
  }

  return {
    origin: { lat, lon },
    radiusMiles,
    date,
    minQuality: minQuality as Quality,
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
