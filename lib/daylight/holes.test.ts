import { describe, test, expect } from 'vitest';
import { holesBeforeDark } from './holes';

const twilight = new Date('2027-04-17T19:52:00-04:00');

describe('holesBeforeDark', () => {
  test('a tee time with ample light completes all 18', () => {
    expect(holesBeforeDark(new Date('2027-04-17T14:10:00-04:00'), twilight)).toBe(18);
  });

  test('a late tee time completes a partial round', () => {
    expect(holesBeforeDark(new Date('2027-04-17T17:10:00-04:00'), twilight)).toBe(11);
  });

  test('holes never exceed 18 however early the tee time', () => {
    expect(holesBeforeDark(new Date('2027-04-17T06:00:00-04:00'), twilight)).toBe(18);
  });

  test('a tee time after dark completes none', () => {
    expect(holesBeforeDark(new Date('2027-04-17T20:30:00-04:00'), twilight)).toBe(0);
  });
});
