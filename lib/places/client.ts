/**
 * Thin client for the course photo and star rating shown on a course
 * card and course page. Deliberately requests nothing beyond a photo
 * reference, the rating and the rating count: review text, hours and
 * phone numbers are licensed content with their own display and
 * caching terms, and this app never shows them.
 *
 * `getPlaceInfo` never throws. A missing place id, a missing API key,
 * a network rejection, a non-200 response, and a response that parses
 * but lacks the fields we read all resolve to the same empty shape -
 * `photoUrl: null, rating: null, ratingCount: null` - with
 * `attribution` still populated, because the attribution string is
 * required wherever Places data appears and the card must render
 * without a broken image or a null rating leaking to the screen.
 */

export type PlaceInfo = {
  photoUrl: string | null;
  rating: number | null;
  ratingCount: number | null;
  attribution: string;
};

const ATTRIBUTION = 'Photo and rating provided by Google';

// Places API (New) field mask: request only what we display.
const FIELD_MASK = 'photos,rating,userRatingCount';
const PLACE_DETAILS_BASE_URL = 'https://places.googleapis.com/v1/places';

/**
 * Shape of a Places API (New) photo resource name, e.g.
 * `places/ChIJ.../photos/AUc7...`. Shared with `app/api/place-photo`,
 * which re-validates any `name` it's given before forwarding it to
 * Google - this is the one place that knows what a well-formed name
 * looks like, so both the client and the route import it from here
 * instead of duplicating the pattern.
 */
export const PLACE_PHOTO_NAME_PATTERN = /^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/;

export function isValidPlacePhotoName(name: string): boolean {
  return PLACE_PHOTO_NAME_PATTERN.test(name);
}

/** The subset of the Places API (New) Place resource we read. */
type PlaceDetailsResponse = {
  photos?: Array<{ name?: string }>;
  rating?: number;
  userRatingCount?: number;
};

function emptyPlaceInfo(): PlaceInfo {
  return { photoUrl: null, rating: null, ratingCount: null, attribution: ATTRIBUTION };
}

/**
 * Points at our own `/api/place-photo` proxy rather than Google's media
 * URL directly. The Google URL only works with `?key=<apiKey>` attached,
 * and this value ends up in a rendered `<img src>` - putting the key
 * there would ship it in page source, devtools and browser history. The
 * proxy route holds the key server-side instead.
 */
function buildPhotoUrl(photoName: string): string {
  return `/api/place-photo?name=${encodeURIComponent(photoName)}`;
}

/**
 * Fetches the photo and rating for one place. Resolves to the empty
 * shape (never rejects) whenever the data isn't available - see the
 * module doc for the full list of paths that degrade this way.
 */
export async function getPlaceInfo(placeId: string | null): Promise<PlaceInfo> {
  const apiKey = process.env.GOOGLE_PLACES_API_KEY;
  if (!placeId || !apiKey) {
    return emptyPlaceInfo();
  }

  let response: Response;
  try {
    response = await fetch(`${PLACE_DETAILS_BASE_URL}/${placeId}`, {
      headers: {
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': FIELD_MASK,
      },
    });
  } catch {
    return emptyPlaceInfo();
  }

  if (!response.ok) {
    return emptyPlaceInfo();
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    return emptyPlaceInfo();
  }

  // Valid JSON can still be `null`, a string, a number, or an array -
  // none of which have the fields below. Only a plain object does.
  if (typeof parsed !== 'object' || parsed === null) {
    return emptyPlaceInfo();
  }

  const data = parsed as PlaceDetailsResponse;
  const photoName = data.photos?.[0]?.name;

  return {
    photoUrl: typeof photoName === 'string' ? buildPhotoUrl(photoName) : null,
    rating: typeof data.rating === 'number' ? data.rating : null,
    ratingCount: typeof data.userRatingCount === 'number' ? data.userRatingCount : null,
    attribution: ATTRIBUTION,
  };
}
