import type { Course, LatLon } from '../courses/types';

const EARTH_RADIUS_MILES = 3958.8;

/**
 * Calculate the straight-line distance in miles between two points on Earth
 * using the Haversine formula.
 */
export function distanceMiles(a: LatLon, b: LatLon): number {
  const φ1 = (a.lat * Math.PI) / 180;
  const φ2 = (b.lat * Math.PI) / 180;
  const Δφ = ((b.lat - a.lat) * Math.PI) / 180;
  const Δλ = ((b.lon - a.lon) * Math.PI) / 180;

  const sinHalfΔφ = Math.sin(Δφ / 2);
  const sinHalfΔλ = Math.sin(Δλ / 2);

  const a_haversine = sinHalfΔφ * sinHalfΔφ + Math.cos(φ1) * Math.cos(φ2) * sinHalfΔλ * sinHalfΔλ;
  const c = 2 * Math.atan2(Math.sqrt(a_haversine), Math.sqrt(1 - a_haversine));
  const d = EARTH_RADIUS_MILES * c;

  return d;
}

/**
 * Return all courses within the given radius of the origin point, sorted by
 * distance (nearest first). Do not mutate the input array.
 */
export function coursesWithin(courses: Course[], origin: LatLon, radiusMiles: number): Course[] {
  const result = courses
    .map((course) => ({
      course,
      distance: distanceMiles(origin, course),
    }))
    .filter(({ distance }) => distance <= radiusMiles)
    .sort((a, b) => a.distance - b.distance)
    .map(({ course }) => course);

  return result;
}
