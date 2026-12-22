import type { LatLon } from '../courses/types';
import { isWithinForecastHorizon } from './horizon';
import type { DayForecast, ForecastResult, HourlyConditions } from './types';

const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';

const HOURLY_FIELDS = [
  'temperature_2m',
  'precipitation_probability',
  'cloud_cover_low',
  'cloud_cover_mid',
  'cloud_cover_high',
  'wind_speed_10m',
] as const;

/**
 * The subset of Open-Meteo's documented hourly response shape we read.
 * Every numeric array's elements are typed `number | null` rather than
 * `number`, because Open-Meteo legitimately returns `null` for an hour
 * where a variable is missing — that is the actual wire shape, not an
 * error case, and `parseDayForecast` below checks for it at runtime
 * rather than trusting a type assertion to make it go away.
 */
type OpenMeteoResponse = {
  hourly?: {
    time?: string[];
    temperature_2m?: (number | null)[];
    precipitation_probability?: (number | null)[];
    cloud_cover_low?: (number | null)[];
    cloud_cover_mid?: (number | null)[];
    cloud_cover_high?: (number | null)[];
    wind_speed_10m?: (number | null)[];
  };
};

function buildRequestUrl(at: LatLon, date: string): string {
  const url = new URL(OPEN_METEO_URL);
  url.searchParams.set('latitude', String(at.lat));
  url.searchParams.set('longitude', String(at.lon));
  url.searchParams.set('hourly', HOURLY_FIELDS.join(','));
  // Imperial units: Fahrenheit and mph, rather than converting ourselves.
  url.searchParams.set('temperature_unit', 'fahrenheit');
  url.searchParams.set('wind_speed_unit', 'mph');
  url.searchParams.set('timezone', 'America/New_York');
  url.searchParams.set('start_date', date);
  url.searchParams.set('end_date', date);
  return url.toString();
}

/**
 * True when `arr` is an array of exactly `length` real numbers — never
 * `null`, never a mismatched length. Open-Meteo returns `null` in place
 * of a number for any hour a variable is missing for, and `Array.isArray`
 * alone can't see that: an array of all `null`s still passes it. A
 * `null` slipping through would silently poison downstream math — a
 * `null` `precipProbability` makes `null > 30` false (so a rainy hour
 * reads as dry), and a `null` `tempF` turns `Math.max` into `NaN` for
 * the whole day's high. A length mismatch against `hourly.time` would
 * misalign every hour after the gap, pairing each timestamp with the
 * wrong reading.
 */
function isNumberArrayOfLength(arr: unknown, length: number): arr is number[] {
  return Array.isArray(arr) && arr.length === length && arr.every((v) => typeof v === 'number');
}

/** Throws if `data` doesn't have the hourly arrays we depend on, or if
 * any of them is short, long, or carries a `null` in place of a number
 * — see `isNumberArrayOfLength`. */
function parseDayForecast(date: string, data: OpenMeteoResponse): DayForecast {
  const hourly = data.hourly;
  if (!hourly || !Array.isArray(hourly.time)) {
    throw new Error('unexpected Open-Meteo response shape');
  }

  const length = hourly.time.length;
  if (
    !isNumberArrayOfLength(hourly.temperature_2m, length) ||
    !isNumberArrayOfLength(hourly.precipitation_probability, length) ||
    !isNumberArrayOfLength(hourly.cloud_cover_low, length) ||
    !isNumberArrayOfLength(hourly.cloud_cover_mid, length) ||
    !isNumberArrayOfLength(hourly.cloud_cover_high, length) ||
    !isNumberArrayOfLength(hourly.wind_speed_10m, length)
  ) {
    throw new Error('unexpected Open-Meteo response shape');
  }

  const temperature_2m = hourly.temperature_2m;
  const precipitation_probability = hourly.precipitation_probability;
  const cloud_cover_low = hourly.cloud_cover_low;
  const cloud_cover_mid = hourly.cloud_cover_mid;
  const cloud_cover_high = hourly.cloud_cover_high;
  const wind_speed_10m = hourly.wind_speed_10m;

  const hours: HourlyConditions[] = hourly.time.map((isoTime, i) => ({
    hour: Number(isoTime.slice(11, 13)),
    tempF: temperature_2m[i],
    precipProbability: precipitation_probability[i],
    cloudLow: cloud_cover_low[i],
    cloudMid: cloud_cover_mid[i],
    cloudHigh: cloud_cover_high[i],
    windMph: wind_speed_10m[i],
  }));

  const highF = Math.max(...hours.map((h) => h.tempF));

  return { date, highF, hours };
}

function failureReason(error: unknown): string {
  return error instanceof Error ? error.message : 'unknown error';
}

/**
 * Fetches one day's hourly forecast for `at`. Never throws: every failure
 * mode - beyond the forecast horizon, network rejection, a non-200
 * response, or an unexpected response shape - resolves to a
 * `ForecastResult` the caller can render without a try/catch. Every screen
 * in this app depends on this client, so a single rejected promise here
 * would take down the whole results page.
 */
export async function fetchDayForecast(
  at: LatLon,
  date: string,
  today: Date = new Date(),
): Promise<ForecastResult> {
  if (!isWithinForecastHorizon(date, today)) {
    return { status: 'beyond-horizon' };
  }

  let response: Response;
  try {
    response = await fetch(buildRequestUrl(at, date));
  } catch (error) {
    return { status: 'unavailable', reason: failureReason(error) };
  }

  if (!response.ok) {
    return { status: 'unavailable', reason: `provider returned status ${response.status}` };
  }

  try {
    const data = (await response.json()) as OpenMeteoResponse;
    return { status: 'ok', forecast: parseDayForecast(date, data) };
  } catch (error) {
    return { status: 'unavailable', reason: failureReason(error) };
  }
}
