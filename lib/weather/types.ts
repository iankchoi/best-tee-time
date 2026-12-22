/**
 * Point forecasts for rain and cloud hold for about five to seven days;
 * beyond that the models cannot resolve the local differences this app
 * exists to exploit. Callers must check the horizon before trusting a
 * forecast rather than render one nobody should trust.
 */
export const FORECAST_HORIZON_DAYS = 7;

export type HourlyConditions = {
  /** 0-23, local time. */
  hour: number;
  tempF: number;
  /** 0-100. */
  precipProbability: number;
  cloudLow: number;
  cloudMid: number;
  cloudHigh: number;
  windMph: number;
};

export type DayForecast = {
  /** YYYY-MM-DD, local calendar date. */
  date: string;
  /** Max tempF across the day's hours. */
  highF: number;
  hours: HourlyConditions[];
};

export type ForecastResult =
  | { status: 'ok'; forecast: DayForecast }
  | { status: 'beyond-horizon' }
  | { status: 'unavailable'; reason: string };
