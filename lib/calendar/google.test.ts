import { describe, expect, test } from 'vitest';
import type { Course } from '../courses/types';
import { courseById } from '../courses/directory';
import type { RoundEvent } from '../rounds/types';
import { googleCalendarUrl } from './google';

const GW = courseById('george-wright-golf-course') as Course;

const EVENT: RoundEvent = {
  courseId: GW.id,
  date: '2027-04-17',
  teeTime: '14:20',
  players: 4,
  holes: 18,
};

describe('googleCalendarUrl', () => {
  test('links to the Google Calendar template with the event prefilled', () => {
    const url = new URL(googleCalendarUrl(EVENT, GW));
    expect(url.origin + url.pathname).toBe('https://calendar.google.com/calendar/render');
    expect(url.searchParams.get('action')).toBe('TEMPLATE');
    expect(url.searchParams.get('text')).toBe('Golf — George Wright Golf Course');
    // April is EDT, UTC-4: 14:20 → 18:20Z, 18:35 → 22:35Z
    expect(url.searchParams.get('dates')).toBe('20270417T182000Z/20270417T223500Z');
    expect(url.searchParams.get('location')).toBe(`${GW.town}, MA`);
  });

  test('a nine-hole round ends earlier here too', () => {
    const url = new URL(googleCalendarUrl({ ...EVENT, holes: 9 }, GW));
    expect(url.searchParams.get('dates')).toBe('20270417T182000Z/20270417T202730Z');
  });
});
