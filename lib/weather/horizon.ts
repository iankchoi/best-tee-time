import { FORECAST_HORIZON_DAYS } from './types';

/** Local midnight for `date`, using the runtime's local timezone. */
function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * Whether `date` (a YYYY-MM-DD local calendar date) falls within the
 * forecast horizon counted from `today`, inclusive of today itself.
 */
export function isWithinForecastHorizon(date: string, today: Date): boolean {
  const [year, month, day] = date.split('-').map(Number);
  const target = new Date(year, month - 1, day);

  const diffDays = Math.round(
    (target.getTime() - startOfLocalDay(today).getTime()) / 86400000,
  );

  return diffDays >= 0 && diffDays < FORECAST_HORIZON_DAYS;
}
