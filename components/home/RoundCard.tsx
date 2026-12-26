'use client';

import type { Course } from '../../lib/courses/types';
import type { Round } from '../../lib/rounds/types';
import { icsDataUrl } from '../../lib/calendar/ics';
import { googleCalendarUrl } from '../../lib/calendar/google';
import { Icon } from '../wizard/icons';

type Props = {
  round: Round;
  course: Course;
  /** The day's high as the forecast stands now, or undefined when no
   * forecast is knowable yet. Deliberately not read off the round's
   * baseline: the baseline is what the weather looked like at booking,
   * and a card showing that would contradict the alert beside it on
   * exactly the rounds the watcher has most to say about. */
  highF?: number;
  /** True when a flagged calendar day pointed at this round. */
  lit: boolean;
};

/** "Saturday, April 17" from a YYYY-MM-DD, never through UTC. */
function formatDay(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
}

/** "2:20pm" from an HH:MM. */
function formatTeeTime(teeTime: string): string {
  const [hours, minutes] = teeTime.split(':').map(Number);
  const period = hours < 12 ? 'am' : 'pm';
  const twelve = hours % 12 === 0 ? 12 : hours % 12;
  return `${twelve}:${String(minutes).padStart(2, '0')}${period}`;
}

/**
 * One booked round: when and where, the facts the spec asks for (group
 * size, holes), a way back to the course's own site, and the two calendar
 * exports.
 *
 * The weather line is the current forecast, handed down by the watcher
 * pass that just fetched it. A round too far out for a forecast says so
 * rather than showing a blank: beyond the 7-day horizon there is
 * genuinely nothing to report, and this app does not guess.
 */
export function RoundCard({ round, course, highF, lit }: Props) {
  return (
    <article className={`round${lit ? ' lit' : ''}`} id={`round-${round.id}`}>
      <div className="rwhen">
        {formatDay(round.date)} · {formatTeeTime(round.teeTime)}
      </div>
      <div className="rname">{course.name}</div>
      <div className="rbottom">
        <div className="rfacts">
          <span className={`tag${typeof highF === 'number' ? ' ok' : ''}`}>
            <Icon name="temp" size={15} />
            {typeof highF === 'number' ? `${Math.round(highF)}°` : 'Not yet known'}
          </span>
          <span className="tag">
            <Icon name="people" size={15} />
            {round.players} {round.players === 1 ? 'player' : 'players'}
          </span>
          <span className="tag">{round.holes} holes</span>
        </div>
        {course.bookingUrl !== null && (
          <a className="linkbtn" href={course.bookingUrl} target="_blank" rel="noreferrer">
            Their site
          </a>
        )}
      </div>
      <div className="calrow">
        <a className="linkbtn" href={icsDataUrl(round, course)} download={`${course.id}.ics`}>
          <Icon name="cal" size={15} />
          Add to Apple Calendar
        </a>
        <a
          className="linkbtn"
          href={googleCalendarUrl(round, course)}
          target="_blank"
          rel="noreferrer"
        >
          <Icon name="cal" size={15} />
          Add to Google Calendar
        </a>
      </div>
    </article>
  );
}
