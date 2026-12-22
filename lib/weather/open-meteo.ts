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

/** The subset of Open-Meteo's documented hourly response shape we read. */
type OpenMeteoResponse = {
  hourly?: {
    time?: string[];
    temperature_2m?: number[];
    precipitation_probability?: number[];
    cloud_cover_low?: number[];
    cloud_cover_mid?: number[];
    cloud_cover_high?: number[];
    wind_speed_10m?: number[];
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

/** Throws if `data` doesn't have the hourly arrays we depend on. */
function parseDayForecast(date: string, data: OpenMeteoResponse): DayForecast {
  const hourly = data.hourly;
  if (
    !hourly ||
    !Array.isArray(hourly.time) ||
    !Array.isArray(hourly.temperature_2m) ||
    !Array.isArray(hourly.precipitation_probability) ||
    !Array.isArray(hourly.cloud_cover_low) ||
    !Array.isArray(hourly.cloud_cover_mid) ||
    !Array.isArray(hourly.cloud_cover_high) ||
    !Array.isArray(hourly.wind_speed_10m)
  ) {
    throw new Error('unexpected Open-Meteo response shape');
  }

  const hours: HourlyConditions[] = hourly.time.map((isoTime, i) => ({
    hour: Number(isoTime.slice(11, 13)),
    tempF: hourly.temperature_2m![i],
    precipProbability: hourly.precipitation_probability![i],
    cloudLow: hourly.cloud_cover_low![i],
    cloudMid: hourly.cloud_cover_mid![i],
    cloudHigh: hourly.cloud_cover_high![i],
    windMph: hourly.wind_speed_10m![i],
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
