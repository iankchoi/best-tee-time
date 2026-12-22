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
  placeId: string | null;
  bookingUrl: string;
  platform: Platform;
};
