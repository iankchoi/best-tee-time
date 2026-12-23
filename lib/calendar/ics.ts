import type { Course } from '../courses/types';
import type { RoundEvent } from '../rounds/types';
import { PACE_MINUTES_PER_18 } from '../daylight/holes';

/**
 * Massachusetts only, so one zone. Written into the event as a TZID
 * alongside a wall-clock time rather than converted to UTC: a golfer who
 * moves the round in their calendar app should see 2:20pm, not an offset
 * that has to be read backwards.
 */
export const EVENT_TIMEZONE = 'America/New_York';

/** RFC 5545 §3.3.11: backslash first, or escaping the escapes doubles them. */
function escapeText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,');
}

/**
 * Folds one content line to RFC 5545 §3.1's 75-octet limit, continuing
 * with CRLF + a single space.
 *
 * Counts octets, not characters: `·` is two bytes and `—` is three, so a
 * course whose name or URL is long enough to need folding would be
 * mis-measured by `.length`. Breaks only between whole characters —
 * splitting a multi-byte sequence would corrupt it — which is why this
 * walks code points rather than slicing the string.
 */
function foldLine(line: string): string {
  if (Buffer.byteLength(line, 'utf8') <= 75) return line;

  const parts: string[] = [];
  let current = '';
  // The first line gets 75 octets; a continuation's leading space costs
  // one of its own, leaving 74.
  let budget = 75;

  for (const char of line) {
    const size = Buffer.byteLength(char, 'utf8');
    if (Buffer.byteLength(current, 'utf8') + size > budget) {
      parts.push(current);
      current = '';
      budget = 74;
    }
    current += char;
  }
  parts.push(current);

  return parts.join('\r\n ');
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * The seconds a round of `holes` takes at the app's standing pace. Not
 * rounded to whole minutes: nine holes is 127.5 minutes, and a round
 * that silently gained or lost thirty seconds would disagree with the
 * tee-time grid built from the same constant.
 */
export function roundDurationSeconds(holes: RoundEvent['holes']): number {
  return Math.round((PACE_MINUTES_PER_18 * holes * 60) / 18);
}

/**
 * The round's start and end as local wall-clock components. Does the
 * arithmetic on a plain seconds count rather than a Date, so no timezone
 * is consulted and the result is the same wall time the golfer booked.
 */
export function roundSpan(event: RoundEvent): { start: string; end: string } {
  const [year, month, day] = event.date.split('-').map(Number);
  const [hour, minute] = event.teeTime.split(':').map(Number);

  const startSeconds = hour * 3600 + minute * 60;
  const endSeconds = startSeconds + roundDurationSeconds(event.holes);

  const stamp = (seconds: number): string => {
    // Days can roll over for a late tee time on a long round; let Date
    // do the calendar arithmetic, in local time, so a month or year
    // boundary is handled rather than assumed away.
    const at = new Date(year, month - 1, day, 0, 0, seconds);
    return (
      `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}` +
      `T${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`
    );
  };

  return { start: stamp(startSeconds), end: stamp(endSeconds) };
}

/** "Golf — George Wright Golf Course" — unescaped; callers escape. */
export function eventTitle(course: Course): string {
  return `Golf — ${course.name}`;
}

/**
 * The event's description. The booking link is included only when the
 * course has one: 11 Massachusetts courses have no website, and an invite
 * reading "… · null" is worse than one with no link at all.
 */
export function eventDescription(event: RoundEvent, course: Course): string {
  const base = `${event.players} players · ${event.holes} holes`;
  return course.bookingUrl === null ? base : `${base} · ${course.bookingUrl}`;
}

/** "Boston, MA" — unescaped; callers escape. */
export function eventLocation(course: Course): string {
  return `${course.town}, MA`;
}

/**
 * One round as a single-event iCalendar file, for Apple Calendar and
 * Outlook. Deliberately minimal: no attendees and no organizer, because
 * a mailed .ics is an event file rather than an invitation and pretending
 * otherwise would be the one thing this app cannot actually do without a
 * Google account.
 */
export function buildIcs(event: RoundEvent, course: Course): string {
  const { start, end } = roundSpan(event);
  // DTSTAMP comes from the round, never from the clock. This function is
  // called on the server and again in the browser for the same round, and
  // a timestamp would differ between the two — React reported it as a
  // hydration mismatch on every page load that listed a round.
  const stamp = `${start}Z`;
  const uid = `${event.courseId}-${event.date}-${event.teeTime.replace(':', '')}@best-tee-time`;
  const description = eventDescription(event, course);

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Best Tee Time//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    `DTSTART;TZID=${EVENT_TIMEZONE}:${start}`,
    `DTEND;TZID=${EVENT_TIMEZONE}:${end}`,
    `SUMMARY:${escapeText(eventTitle(course))}`,
    `LOCATION:${escapeText(eventLocation(course))}`,
    `DESCRIPTION:${escapeText(description)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

/**
 * The same file as something an `<a download>` can point at. A data URL
 * rather than an endpoint: the calendar is generated from data already on
 * screen, so a round trip through the server would add a route whose only
 * job is to hand back what the page already knows.
 */
export function icsDataUrl(event: RoundEvent, course: Course): string {
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(buildIcs(event, course))}`;
}
