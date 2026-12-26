import type { LatLon } from '../courses/types';

const TEXT_SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText';
const FIELD_MASK = 'places.id,places.displayName,places.location';

/**
 * How far a candidate may sit from the course's own coordinates. Golf
 * courses are large and the two sources pin different parts of them —
 * a clubhouse against a centroid — so this is generous. It exists to
 * reject a same-named course in another state, not to demand precision.
 */
const MAX_MATCH_KM = 5;

/**
 * Words that appear in half the course names in Massachusetts. Two names
 * sharing only these have not been shown to be the same place.
 */
const COMMON_WORDS = new Set([
  'golf', 'course', 'club', 'country', 'links', 'the', 'at', 'and', 'of',
  'municipal', 'public', 'national', 'park',
]);

type Candidate = {
  id?: string;
  displayName?: { text?: string };
  location?: { latitude?: number; longitude?: number };
};

function distinctiveWords(name: string): Set<string> {
  return new Set(
    name
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2 && !COMMON_WORDS.has(w)),
  );
}

/** Rough great-circle distance. Precision beyond a kilometre is not needed here. */
function kmBetween(a: LatLon, b: { latitude: number; longitude: number }): number {
  const dLat = (b.latitude - a.lat) * 111;
  const dLon = (b.longitude - a.lon) * 111 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dLat, dLon);
}

/**
 * Whether this candidate is the same course, on two independent
 * grounds: it is nearby, and its name shares a distinctive word.
 *
 * Both are required. Distance alone accepts the neighbouring course at a
 * 36-hole complex; name alone accepts a same-named course in Florida.
 */
function isSameCourse(name: string, at: LatLon, candidate: Candidate): boolean {
  const { latitude, longitude } = candidate.location ?? {};
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return false;
  if (kmBetween(at, { latitude, longitude }) > MAX_MATCH_KM) return false;

  const wanted = distinctiveWords(name);
  const found = distinctiveWords(candidate.displayName?.text ?? '');
  if (wanted.size === 0) return false;

  return [...wanted].some((w) => found.has(w));
}

/**
 * The Google place id for a course, or null.
 *
 * Null rather than a doubtful match, deliberately: a wrong place id puts
 * another course's photograph and another course's star rating on this
 * course's page, which is worse than the empty slot that is there today.
 * Being unsure is a result, not a failure.
 *
 * Never throws, matching `getPlaceInfo` in this directory. With no API
 * key it makes no request at all, so the ingest runs without one and
 * simply leaves every `placeId` null.
 */
export async function findPlaceId(name: string, at: LatLon): Promise<string | null> {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) return null;

  let response: Response;
  try {
    response = await fetch(TEXT_SEARCH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // Header, never the query string: a key in a URL ends up in logs.
        'X-Goog-Api-Key': key,
        'X-Goog-FieldMask': FIELD_MASK,
      },
      body: JSON.stringify({
        textQuery: name,
        locationBias: {
          circle: { center: { latitude: at.lat, longitude: at.lon }, radius: MAX_MATCH_KM * 1000 },
        },
        maxResultCount: 5,
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return null;
  }

  if (!response.ok) return null;

  try {
    const body = (await response.json()) as { places?: Candidate[] };
    const match = (body.places ?? []).find((c) => isSameCourse(name, at, c));
    return match?.id ?? null;
  } catch {
    return null;
  }
}
