const OPEN_METEO_GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';

/** Enough results that a common town name's Massachusetts match (if any) is almost always present. */
const RESULT_COUNT = 20;

const MASSACHUSETTS = 'Massachusetts';

export type GeocodeMatch = {
  lat: number;
  lon: number;
  /** e.g. "Concord, MA" — what to show in place of the raw typed text. */
  label: string;
};

export type GeocodeResult =
  | { status: 'ok'; match: GeocodeMatch }
  | { status: 'no-match' }
  | { status: 'unavailable'; reason: string };

/** The subset of Open-Meteo's documented geocoding response shape we read. */
type OpenMeteoGeocodingResponse = {
  results?: {
    name?: string;
    latitude?: number;
    longitude?: number;
    admin1?: string;
    country_code?: string;
  }[];
};

function buildRequestUrl(name: string): string {
  const url = new URL(OPEN_METEO_GEOCODING_URL);
  url.searchParams.set('name', name);
  url.searchParams.set('count', String(RESULT_COUNT));
  url.searchParams.set('language', 'en');
  url.searchParams.set('format', 'json');
  // This app only ever searches Massachusetts; a same-named town in
  // another state (Springfield, MO; Concord, NH) is not a match.
  url.searchParams.set('countryCode', 'US');
  return url.toString();
}

/**
 * Picks the first Massachusetts result, ignoring any same-named town
 * elsewhere in the country. Returns null when the response has no
 * results array, or none of its entries are in Massachusetts.
 */
function findMassachusettsMatch(data: OpenMeteoGeocodingResponse): GeocodeMatch | null {
  const results = data.results;
  if (!Array.isArray(results)) return null;

  const hit = results.find(
    (r) =>
      r.admin1 === MASSACHUSETTS &&
      typeof r.latitude === 'number' &&
      typeof r.longitude === 'number' &&
      typeof r.name === 'string',
  );
  if (!hit) return null;

  return { lat: hit.latitude!, lon: hit.longitude!, label: `${hit.name}, MA` };
}

/**
 * Every Massachusetts result, in the provider's own relevance order,
 * de-duplicated by town name. Powers the type-ahead suggestions;
 * `findMassachusettsMatch` is the same filter narrowed to the first hit.
 */
function findMassachusettsMatches(data: OpenMeteoGeocodingResponse): GeocodeMatch[] {
  const results = data.results;
  if (!Array.isArray(results)) return [];

  const seen = new Set<string>();
  const matches: GeocodeMatch[] = [];
  for (const r of results) {
    if (
      r.admin1 !== MASSACHUSETTS ||
      typeof r.latitude !== 'number' ||
      typeof r.longitude !== 'number' ||
      typeof r.name !== 'string'
    ) {
      continue;
    }
    const label = `${r.name}, MA`;
    if (seen.has(label)) continue;
    seen.add(label);
    matches.push({ lat: r.latitude, lon: r.longitude, label });
  }
  return matches;
}

function failureReason(error: unknown): string {
  return error instanceof Error ? error.message : 'unknown error';
}

export type SuggestResult =
  | { status: 'ok'; matches: GeocodeMatch[] }
  | { status: 'unavailable'; reason: string };

/**
 * Type-ahead suggestions for the town field. Same provider, same
 * Massachusetts restriction and the same never-throws discipline as
 * `geocodeTown`; the difference is that this returns every match rather
 * than committing to the first, so the golfer picks rather than guesses.
 *
 * An empty or very short query returns no matches without a network
 * call — one or two letters match half the state and cost a request to
 * say nothing useful.
 */
export async function suggestTowns(query: string, limit = 6): Promise<SuggestResult> {
  const name = query.trim();
  if (name.length < 3) return { status: 'ok', matches: [] };

  let response: Response;
  try {
    response = await fetch(buildRequestUrl(name));
  } catch (error) {
    return { status: 'unavailable', reason: failureReason(error) };
  }

  if (!response.ok) {
    return { status: 'unavailable', reason: `provider returned status ${response.status}` };
  }

  try {
    const data = (await response.json()) as OpenMeteoGeocodingResponse;
    return { status: 'ok', matches: findMassachusettsMatches(data).slice(0, limit) };
  } catch (error) {
    return { status: 'unavailable', reason: failureReason(error) };
  }
}

/**
 * Resolves a typed town name to coordinates, restricted to
 * Massachusetts. Never throws, mirroring lib/weather/open-meteo.ts:
 * every failure mode - no query, a network rejection, a non-200
 * response, an unexpected response shape, or simply no Massachusetts
 * match - resolves to a `GeocodeResult` the caller can render without
 * a try/catch. Callers must treat `no-match` and `unavailable` as
 * reasons not to proceed with a guessed location, not as a resolved
 * one.
 */
export async function geocodeTown(query: string): Promise<GeocodeResult> {
  const name = query.trim();
  if (!name) return { status: 'no-match' };

  let response: Response;
  try {
    response = await fetch(buildRequestUrl(name));
  } catch (error) {
    return { status: 'unavailable', reason: failureReason(error) };
  }

  if (!response.ok) {
    return { status: 'unavailable', reason: `provider returned status ${response.status}` };
  }

  try {
    const data = (await response.json()) as OpenMeteoGeocodingResponse;
    const match = findMassachusettsMatch(data);
    return match ? { status: 'ok', match } : { status: 'no-match' };
  } catch (error) {
    return { status: 'unavailable', reason: failureReason(error) };
  }
}
