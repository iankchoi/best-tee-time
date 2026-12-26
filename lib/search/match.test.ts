import { describe, expect, test } from 'vitest';
import type { HourlyConditions } from '../weather/types';
import type { ScoredCourse } from './sort';
import { NO_TEMP_FLOOR } from '../../components/wizard/prefs';
import { matchRow, partition, type Filters } from './match';

const LOOSE: Filters = { minQuality: 0, minTempF: NO_TEMP_FLOOR, maxMiles: 25 };
const WARM_ONLY: Filters = { minQuality: 0, minTempF: 70, maxMiles: 25 };
const SUNNY_ONLY: Filters = { minQuality: 3, minTempF: NO_TEMP_FLOOR, maxMiles: 25 };

function hour(h: number, over: Partial<HourlyConditions> = {}): HourlyConditions {
  return { hour: h, tempF: 62, precipProbability: 0, cloudLow: 5, cloudMid: 5, cloudHigh: 5, windMph: 6, ...over };
}

function row(over: Partial<ScoredCourse> = {}): ScoredCourse {
  return {
    course: { id: 'a', name: 'A', town: 'T', lat: 42, lon: -71, holes: 18, par: 72,
      yards: 6200, slope: 120, rating: 70, placeId: null, bookingUrl: null,
      access: 'public', sourceId: null, platform: 'none' },
    miles: 10,
    forecast: { date: '2027-05-15', highF: 64, hours: [] },
    fit: null,
    qualifyingHours: 0,
    playableHours: Array.from({ length: 10 }, (_, i) => hour(i + 7)),
    status: 'ok',
    ...over,
  };
}

const goodDay = () => row();
const coldDay = () => row({ playableHours: Array.from({ length: 10 }, (_, i) => hour(i + 7, { tempF: 45 })) });
const cloudyDay = () => row({ playableHours: Array.from({ length: 10 }, (_, i) => hour(i + 7, { cloudLow: 90, cloudMid: 90, cloudHigh: 90 })) });

describe('matchRow', () => {
  test('a course with qualifying hours fits', () => {
    expect(matchRow(goodDay(), LOOSE).verdict).toBe('fits');
  });

  test('a course too cold for what was asked does not', () => {
    expect(matchRow(coldDay(), WARM_ONLY).verdict).toBe('does-not-fit');
  });

  test('a course too cloudy for what was asked does not', () => {
    expect(matchRow(cloudyDay(), SUNNY_ONLY).verdict).toBe('does-not-fit');
  });

  // The distinction this type exists for.
  test('a course past the horizon is unknown, not a non-match', () => {
    expect(matchRow(row({ status: 'beyond-horizon', playableHours: [] }), LOOSE).verdict).toBe('unknown');
  });

  test('a course whose forecast failed is unknown, not a non-match', () => {
    expect(matchRow(row({ status: 'unavailable', playableHours: [] }), LOOSE).verdict).toBe('unknown');
  });

  test('a course further than asked does not fit, whatever its weather', () => {
    expect(matchRow(row({ miles: 40 }), LOOSE).verdict).toBe('does-not-fit');
  });

  test('distance is judged before weather, so an unknown day far away still does not fit', () => {
    expect(matchRow(row({ miles: 40, status: 'unavailable', playableHours: [] }), LOOSE).verdict)
      .toBe('does-not-fit');
  });

  test('a row that fits carries its window and its hour count', () => {
    const m = matchRow(goodDay(), LOOSE);
    expect(m.fit).not.toBeNull();
    expect(m.qualifyingHours).toBe(10);
  });

  test('the count reflects the filters asked for, not the ones the server used', () => {
    // This is the whole point: the same row, two different answers.
    expect(matchRow(coldDay(), LOOSE).qualifyingHours).toBe(10);
    expect(matchRow(coldDay(), WARM_ONLY).qualifyingHours).toBe(0);
  });

  test('a row that does not fit keeps its figures, for the group that shows them', () => {
    const m = matchRow(coldDay(), WARM_ONLY);
    expect(m.forecast?.highF).toBe(64);
    expect(m.playableHours.length).toBeGreaterThan(0);
  });
});

describe('partition', () => {
  test('every row lands in exactly one group', () => {
    const rows = [goodDay(), coldDay(), row({ status: 'unavailable', playableHours: [] })];
    const p = partition(rows, WARM_ONLY);
    expect(p.fits.length + p.doesNotFit.length + p.unknown.length).toBe(3);
  });

  test('the groups are what they say', () => {
    // goodDay is 62°, so it only clears a 70° floor if we warm it.
    const warmDay = row({ playableHours: Array.from({ length: 10 }, (_, i) => hour(i + 7, { tempF: 75 })) });
    const p = partition([warmDay, coldDay(), row({ status: 'beyond-horizon', playableHours: [] })], WARM_ONLY);
    expect(p.fits).toHaveLength(1);
    expect(p.doesNotFit).toHaveLength(1);
    expect(p.unknown).toHaveLength(1);
  });

  test('loosening the filters moves rows between groups without losing any', () => {
    const rows = [goodDay(), coldDay()];
    expect(partition(rows, WARM_ONLY).fits).toHaveLength(0);
    expect(partition(rows, LOOSE).fits).toHaveLength(2);
  });

  test('no rows is three empty groups, not an error', () => {
    expect(partition([], LOOSE)).toEqual({ fits: [], doesNotFit: [], unknown: [] });
  });
});
