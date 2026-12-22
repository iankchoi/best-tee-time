export type LatLon = {
  lat: number;
  lon: number;
};

export type Platform = 'golfnow' | 'foreup' | 'chronogolf' | 'teesnap' | 'none';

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
  bookingUrl: string;
  platform: Platform;
};
