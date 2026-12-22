import { describe, test, expect } from 'vitest';
import { isWithinForecastHorizon } from './horizon';

const TODAY = new Date('2027-04-13T09:00:00-04:00');

describe('isWithinForecastHorizon', () => {
  test('a date inside seven days is within the horizon', () => {
    expect(isWithinForecastHorizon('2027-04-17', TODAY)).toBe(true);
  });

  test('a date beyond seven days is outside the horizon', () => {
    expect(isWithinForecastHorizon('2027-04-28', TODAY)).toBe(false);
  });

  test('today is within the horizon', () => {
    expect(isWithinForecastHorizon('2027-04-13', TODAY)).toBe(true);
  });
});
