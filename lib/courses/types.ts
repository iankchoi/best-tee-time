export type LatLon = {
  lat: number;
  lon: number;
};

export type Platform = 'golfnow' | 'foreup' | 'chronogolf' | 'teesnap' | 'none';

/**
 * How a course can be played. Semi-private and resort courses are in the
 * directory because most of them take public play, but they are marked:
 * the source cannot tell which ones in fact do not.
 */
export type CourseAccess = 'public' | 'municipal' | 'semi-private' | 'resort';

export const COURSE_ACCESS_VALUES: readonly CourseAccess[] = [
  'public', 'municipal', 'semi-private', 'resort',
];

export type Course = {
  id: string;
  name: string;
  town: string;
  lat: number;
  lon: number;
  holes: number;
  par: number | null;
  yards: number | null;
  slope: number | null;
  rating: number | null;
  /**
   * A bare Google Places (New) place id, e.g. `'ChIJN1t_tDeuEmsRUsoyG83frY4'`
   * — never a resource name (`'places/ChIJ...'`). `lib/places/client.ts`
   * builds its Place Details request URL as
   * `${PLACE_DETAILS_BASE_URL}/${placeId}`, which is already the full
   * `places/{id}` path (`PLACE_DETAILS_BASE_URL` ends in `.../v1/places`);
   * a resource name here would double up into `.../v1/places/places/{id}`
   * (see C1 in the fix-wave report). This is unrelated to a Places photo
   * *name* (`'places/{id}/photos/{photoId}'`, see
   * `PLACE_PHOTO_NAME_PATTERN`), which is a different, genuinely
   * prefixed identifier returned by the Place Details response itself,
   * not stored on `Course`.
   */
  placeId: string | null;
  /**
   * The course's own site. Null for the courses that have no website at
   * all — 11 of the 276 in Massachusetts — so every control built from
   * this has to cope with its absence rather than render a dead link.
   */
  bookingUrl: string | null;
  access: CourseAccess;
  /**
   * The OpenGolfAPI record this came from, so a later ingest can match a
   * course whose name has changed. Null for a record seeded by hand.
   */
  sourceId: string | null;
  platform: Platform;
};
