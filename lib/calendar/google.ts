import type { Course } from '../courses/types';
import type { RoundEvent } from '../rounds/types';
import { eventLocation, eventTitle, roundDurationSeconds } from './ics';

const TEMPLATE_URL = 'https://calendar.google.com/calendar/render';

/** YYYYMMDDTHHMMSSZ — what Google's template parameter expects. */
function utcStamp(at: Date): string {
  return `${at.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`;
}

/**
 * A prefilled Google Calendar event the golfer confirms in their own
 * account — a link, not an API call, so this needs no OAuth client, no
 * Google Cloud project and no stored token.
 *
 * Google's template takes UTC, so unlike the .ics (which carries a TZID
 * and a wall-clock time) this has to convert. It does so through the
 * runtime's own timezone: the app covers Massachusetts and runs on the
 * author's Mac, so local time is Eastern. A machine set to another zone
 * would offset the link by that difference.
 */
export function googleCalendarUrl(event: RoundEvent, course: Course): string {
  const [year, month, day] = event.date.split('-').map(Number);
  const [hour, minute] = event.teeTime.split(':').map(Number);

  const start = new Date(year, month - 1, day, hour, minute, 0);
  const end = new Date(start.getTime() + roundDurationSeconds(event.holes) * 1000);

  const url = new URL(TEMPLATE_URL);
  url.searchParams.set('action', 'TEMPLATE');
  url.searchParams.set('text', eventTitle(course));
  url.searchParams.set('dates', `${utcStamp(start)}/${utcStamp(end)}`);
  url.searchParams.set('location', eventLocation(course));
  url.searchParams.set(
    'details',
    `${event.players} players · ${event.holes} holes · ${course.bookingUrl}`,
  );
  return url.toString();
}
