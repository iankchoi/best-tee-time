import { describe, expect, test, vi } from 'vitest';
import type { Course } from '../courses/types';
import { courseById } from '../courses/directory';
import type { RoundEvent } from '../rounds/types';
import { buildIcs, icsDataUrl } from './ics';

/** A real directory record, so the name and town under test are the
 * ones a golfer would actually see. */
const GW = courseById('george-wright-golf-course') as Course;

const EVENT: RoundEvent = {
  courseId: GW.id,
  date: '2027-04-17',
  teeTime: '14:20',
  players: 4,
  holes: 18,
};

describe('buildIcs', () => {
  test('produces a valid single-event calendar', () => {
    const ics = buildIcs(EVENT, GW);
    expect(ics).toMatch(/^BEGIN:VCALENDAR/);
    expect(ics.trimEnd()).toMatch(/END:VCALENDAR$/);
    expect(ics).toContain('VERSION:2.0');
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('END:VEVENT');
  });

  test('the event names the course and carries its town', () => {
    const ics = buildIcs(EVENT, GW);
    expect(ics).toContain('SUMMARY:Golf — George Wright Golf Course');
    expect(ics).toContain('LOCATION:Boston\\, MA');
  });

  test('the event runs for the round, not a point in time', () => {
    // 2:20pm tee, 18 holes at 255 minutes → ends 18:35
    const ics = buildIcs({ ...EVENT, teeTime: '14:20', holes: 18 }, GW);
    expect(ics).toContain('DTSTART;TZID=America/New_York:20270417T142000');
    expect(ics).toContain('DTEND;TZID=America/New_York:20270417T183500');
  });

  test('a nine-hole round books half the time', () => {
    // 255 / 2 = 127.5 minutes → 2h 07m 30s
    const ics = buildIcs({ ...EVENT, teeTime: '14:20', holes: 9 }, GW);
    expect(ics).toContain('DTEND;TZID=America/New_York:20270417T162730');
  });

  test('lines use CRLF, as the format requires', () => {
    expect(buildIcs(EVENT, GW)).toContain('\r\n');
  });

  test('a comma in the course name is escaped, not left to split the field', () => {
    const ics = buildIcs(EVENT, { ...GW, name: 'Stow Acres, North' });
    expect(ics).toContain('SUMMARY:Golf — Stow Acres\\, North');
  });

  test('a backslash is escaped before the characters that follow it', () => {
    // Escaping in the wrong order turns one backslash into two commas'
    // worth of nonsense; this pins the order.
    const ics = buildIcs(EVENT, { ...GW, name: 'Back\\slash' });
    expect(ics).toContain('SUMMARY:Golf — Back\\\\slash');
  });

  test('the group size is on the event, not left to memory', () => {
    expect(buildIcs(EVENT, GW)).toMatch(/DESCRIPTION:.*4 players/);
  });
});

describe('the same round always produces the same file', () => {
  // Regression: DTSTAMP was `new Date()`, so the server and the browser
  // built different hrefs for the same round and React reported a
  // hydration mismatch on every page load that listed one.
  test('two calls a minute apart are byte-identical', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2027-04-10T09:30:00Z'));
      const first = buildIcs(EVENT, GW);
      vi.setSystemTime(new Date('2027-04-10T09:31:00Z'));
      expect(buildIcs(EVENT, GW)).toBe(first);
    } finally {
      vi.useRealTimers();
    }
  });

  test('a different round still produces a different file', () => {
    expect(buildIcs({ ...EVENT, teeTime: '08:10' }, GW)).not.toBe(buildIcs(EVENT, GW));
  });
});

describe('icsDataUrl', () => {
  test('is a calendar the browser will download', () => {
    const url = icsDataUrl(EVENT, GW);
    const prefix = 'data:text/calendar;charset=utf-8,';
    expect(url.startsWith(prefix)).toBe(true);
    expect(decodeURIComponent(url.slice(prefix.length))).toContain('BEGIN:VEVENT');
  });
});
