import type { LatLon } from '../courses/types';

/**
 * Solar position algorithm following Jean Meeus, "Astronomical
 * Algorithms" (2nd ed.), chapters 25 (solar coordinates) and 15 (rise/set
 * times), as popularized by the NOAA Solar Calculator
 * (https://gml.noaa.gov/grad/solcalc/calcdetails.html). This is the
 * standard low-precision solar position formula: accurate to roughly a
 * minute for civil purposes, which is what we need here.
 *
 * The calculation produces a hour angle for a given "zenith" (90° minus
 * the solar elevation at which the event occurs): 90.833° for sunset
 * (accounts for atmospheric refraction and the sun's apparent radius) and
 * 96° for the end of civil twilight (elevation -6°).
 */

const SUNSET_ZENITH_DEGREES = 90.833; // elevation -0.833°
const CIVIL_TWILIGHT_ZENITH_DEGREES = 96; // elevation -6°

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function toDegrees(radians: number): number {
  return (radians * 180) / Math.PI;
}

function mod360(degrees: number): number {
  return ((degrees % 360) + 360) % 360;
}

/** Julian Date for the exact UTC instant represented by `date`. */
function julianDate(date: Date): number {
  return date.getTime() / 86400000 + 2440587.5;
}

type SolarParameters = {
  /** Sun's declination, in radians. */
  declination: number;
  /** Equation of time, in minutes. */
  equationOfTimeMinutes: number;
};

/** Sun's declination and the equation of time for the instant `date`. */
function solarParameters(date: Date): SolarParameters {
  const julianCentury = (julianDate(date) - 2451545.0) / 36525;
  const t = julianCentury;

  const geomMeanLongDeg = mod360(280.46646 + t * (36000.76983 + t * 0.0003032));
  const geomMeanAnomDeg = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const eccentricity = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);

  const mRad = toRadians(geomMeanAnomDeg);
  const equationOfCenter =
    Math.sin(mRad) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * mRad) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * mRad) * 0.000289;

  const trueLongDeg = geomMeanLongDeg + equationOfCenter;
  const omegaDeg = 125.04 - 1934.136 * t;
  const apparentLongDeg = trueLongDeg - 0.00569 - 0.00478 * Math.sin(toRadians(omegaDeg));

  const meanObliquityDeg =
    23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const obliquityCorrectionDeg = meanObliquityDeg + 0.00256 * Math.cos(toRadians(omegaDeg));

  const declination = Math.asin(
    Math.sin(toRadians(obliquityCorrectionDeg)) * Math.sin(toRadians(apparentLongDeg)),
  );

  const y = Math.tan(toRadians(obliquityCorrectionDeg) / 2) ** 2;
  const geomMeanLongRad = toRadians(geomMeanLongDeg);
  const equationOfTimeMinutes =
    4 *
    toDegrees(
      y * Math.sin(2 * geomMeanLongRad) -
        2 * eccentricity * Math.sin(mRad) +
        4 * eccentricity * y * Math.sin(mRad) * Math.cos(2 * geomMeanLongRad) -
        0.5 * y * y * Math.sin(4 * geomMeanLongRad) -
        1.25 * eccentricity * eccentricity * Math.sin(2 * mRad),
    );

  return { declination, equationOfTimeMinutes };
}

/**
 * Hour angle, in degrees, between solar noon and the moment the sun
 * crosses the given zenith angle at the given latitude and declination.
 */
function hourAngleDegrees(latDeg: number, declination: number, zenithDeg: number): number {
  const latRad = toRadians(latDeg);
  const zenithRad = toRadians(zenithDeg);

  const cosHourAngle =
    Math.cos(zenithRad) / (Math.cos(latRad) * Math.cos(declination)) -
    Math.tan(latRad) * Math.tan(declination);

  return toDegrees(Math.acos(cosHourAngle));
}

/**
 * Build a local Date on the same calendar day as `base` (using the
 * runtime's local timezone), offset by `secondsPastMidnight` seconds. This
 * app is local-only and Massachusetts-specific, so the runtime's local
 * timezone is assumed to be the course's timezone (America/New_York) -
 * exactly the assumption `vitest.config.ts` pins for tests.
 */
function buildLocalDate(base: Date, secondsPastMidnight: number): Date {
  return new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate(),
    0,
    0,
    Math.round(secondsPastMidnight),
  );
}

/**
 * Sunset and the end of civil twilight, as local Date values, for the
 * given location on the calendar day of `date`.
 */
export function sunTimes(at: LatLon, date: Date): { sunset: Date; civilTwilightEnd: Date } {
  const { declination, equationOfTimeMinutes } = solarParameters(date);

  // Local standard/daylight offset from UTC, in hours, for this calendar
  // day (positive east of UTC). getTimezoneOffset() returns UTC-minus-local
  // in minutes, so negate and convert.
  const timezoneHours = -date.getTimezoneOffset() / 60;

  const solarNoonLocalMinutes = 720 - 4 * at.lon - equationOfTimeMinutes + 60 * timezoneHours;

  const sunsetHourAngle = hourAngleDegrees(at.lat, declination, SUNSET_ZENITH_DEGREES);
  const civilTwilightHourAngle = hourAngleDegrees(
    at.lat,
    declination,
    CIVIL_TWILIGHT_ZENITH_DEGREES,
  );

  const sunsetLocalMinutes = solarNoonLocalMinutes + 4 * sunsetHourAngle;
  const civilTwilightLocalMinutes = solarNoonLocalMinutes + 4 * civilTwilightHourAngle;

  return {
    sunset: buildLocalDate(date, sunsetLocalMinutes * 60),
    civilTwilightEnd: buildLocalDate(date, civilTwilightLocalMinutes * 60),
  };
}
