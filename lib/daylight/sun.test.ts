import { describe, test, expect } from 'vitest';
import { sunTimes } from './sun';

// Concord MA, 17 April 2027
const CONCORD = { lat: 42.46, lon: -71.35 };

describe('sunTimes', () => {
  test('sunset is in the expected evening window', () => {
    const { sunset } = sunTimes(CONCORD, new Date('2027-04-17T12:00:00-04:00'));
    const mins = sunset.getHours() * 60 + sunset.getMinutes();
    expect(mins).toBeGreaterThan(19 * 60); // after 7:00pm
    expect(mins).toBeLessThan(19 * 60 + 40); // before 7:40pm
  });

  test('civil twilight ends 25 to 40 minutes after sunset', () => {
    const { sunset, civilTwilightEnd } = sunTimes(CONCORD, new Date('2027-04-17T12:00:00-04:00'));
    const gap = (civilTwilightEnd.getTime() - sunset.getTime()) / 60000;
    expect(gap).toBeGreaterThan(25);
    expect(gap).toBeLessThan(40);
  });

  test('December sunset is far earlier than April sunset', () => {
    const apr = sunTimes(CONCORD, new Date('2027-04-17T12:00:00-04:00')).sunset.getHours();
    const dec = sunTimes(CONCORD, new Date('2027-12-17T12:00:00-05:00')).sunset.getHours();
    expect(dec).toBeLessThan(apr);
  });
});
