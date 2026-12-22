'use client';

import { useState } from 'react';

export type CalendarMonth = { year: number; month: number };

type Props = {
  month: CalendarMonth;
  /** YYYY-MM-DD for every day that has at least one round. */
  bookedDates: ReadonlySet<string>;
  /** Called with the YYYY-MM-DD of a flagged day the golfer clicked. */
  onPickDay: (date: string) => void;
};

const DAY_INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function isoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function shift({ year, month }: CalendarMonth, by: number): CalendarMonth {
  const at = new Date(year, month + by, 1);
  return { year: at.getFullYear(), month: at.getMonth() };
}

/**
 * A month grid with a red flag on each booked day. Clicking a flagged day
 * is the only interaction: every other square is inert, because a day
 * with nothing booked has nothing to scroll to and a button that does
 * nothing is worse than no button.
 *
 * Paging the month is local state rather than a prop, since the rounds
 * are already all in hand — moving to May doesn't need the server.
 */
export function MonthCalendar({ month: initialMonth, bookedDates, onPickDay }: Props) {
  const [month, setMonth] = useState(initialMonth);

  const firstWeekday = new Date(month.year, month.month, 1).getDay();
  const dayCount = new Date(month.year, month.month + 1, 0).getDate();
  const today = new Date();
  const todayIso = isoDate(today.getFullYear(), today.getMonth(), today.getDate());

  return (
    <div className="cal">
      <div className="calhead">
        <strong>
          {MONTH_NAMES[month.month]} {month.year}
        </strong>
        <div className="calnav">
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => setMonth(shift(month, -1))}
          >
            ‹
          </button>
          <button
            type="button"
            aria-label="Next month"
            onClick={() => setMonth(shift(month, 1))}
          >
            ›
          </button>
        </div>
      </div>

      <div className="calgrid" role="grid" aria-label={`${MONTH_NAMES[month.month]} ${month.year}`}>
        {DAY_INITIALS.map((initial, i) => (
          <div key={`${initial}${i}`} className="cdow" aria-hidden="true">
            {initial}
          </div>
        ))}
        {Array.from({ length: firstWeekday }, (_, i) => (
          <div key={`pad${i}`} className="cday pad" aria-hidden="true" />
        ))}
        {Array.from({ length: dayCount }, (_, i) => {
          const day = i + 1;
          const iso = isoDate(month.year, month.month, day);
          const booked = bookedDates.has(iso);
          const classes = ['cday'];
          if (iso === todayIso) classes.push('today');
          if (booked) classes.push('has');

          // A day with nothing booked is plain text: there is nothing for
          // a click to do, and nothing for a keyboard user to land on.
          if (!booked) {
            return (
              <div key={iso} className={classes.join(' ')}>
                {day}
              </div>
            );
          }

          return (
            <button
              key={iso}
              type="button"
              className={classes.join(' ')}
              aria-label={`${day} ${MONTH_NAMES[month.month]} — round booked`}
              onClick={() => onPickDay(iso)}
            >
              {day}
              <span className="dot" aria-hidden="true">
                <svg width="9" height="9" viewBox="0 0 9 9" fill="currentColor">
                  <path d="M1 0h1v9H1z" />
                  <path d="M2 .5h5.5L6 2.6l1.5 2.1H2z" />
                </svg>
              </span>
            </button>
          );
        })}
      </div>

      <p className="callegend">
        <span className="flagmark" aria-hidden="true">
          ⚑
        </span>
        A round booked
      </p>
    </div>
  );
}
