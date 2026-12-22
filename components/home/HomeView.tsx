'use client';

import { useState } from 'react';
import type { Course } from '../../lib/courses/types';
import { courseById } from '../../lib/courses/directory';
import type { Round } from '../../lib/rounds/types';
import type { RoundChange } from '../../lib/rounds/watch';
import { IconSprite } from '../wizard/icons';
import { MonthCalendar, type CalendarMonth } from './MonthCalendar';
import { RoundCard } from './RoundCard';

export type HomeViewProps = {
  /** Upcoming rounds, soonest first — the order `upcomingRounds` returns. */
  rounds: Round[];
  /** Keyed by round id. Absent means nothing to say about that round. */
  changes: Record<number, RoundChange>;
  /** The day's high for each round as the forecast stands now, keyed by
   * round id. Absent means no forecast is knowable yet. */
  highs: Record<number, number>;
  /** The month the calendar opens on. Defaults to the current one; tests
   * pin it so a fixture round in April is visible in December. */
  initialMonth?: CalendarMonth;
};

function thisMonth(): CalendarMonth {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() };
}

export function HomeView({ rounds, changes, highs, initialMonth }: HomeViewProps) {
  // The round a flagged calendar day points at. Null until one is clicked.
  const [litRoundId, setLitRoundId] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState<ReadonlySet<number>>(new Set());

  // A round whose course has left the directory has nothing to render —
  // no name, no booking link, no calendar event. Skipping it keeps the
  // row on record without taking the screen down with it.
  const known = rounds
    .map((round) => ({ round, course: courseById(round.courseId) }))
    .filter((entry): entry is { round: Round; course: Course } => entry.course !== undefined);

  const bookedDates = new Set(known.map(({ round }) => round.date));

  const alerts = known
    .map(({ round, course }) => ({ round, course, change: changes[round.id] }))
    .filter((entry) => entry.change !== undefined && !dismissed.has(entry.round.id));

  async function dismiss(roundId: number) {
    // Optimistic: the alert goes quiet immediately, because a golfer who
    // clicked dismiss has already read it. The server call only has to
    // make it stay quiet on the next page load.
    setDismissed((prev) => new Set(prev).add(roundId));
    try {
      await fetch(`/api/rounds/${roundId}/alert`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ state: 'dismissed' }),
      });
    } catch {
      // Nothing to tell the golfer: the alert is gone from this screen
      // either way, and the worst case is that it returns next visit.
    }
  }

  return (
    <div className="shell">
      <IconSprite />
      <section id="sHome">
        <div className="hhead">
          <h1>Your rounds</h1>
        </div>

        <div className="home-grid">
          <div className="hleft">
            <MonthCalendar
              month={initialMonth ?? thisMonth()}
              bookedDates={bookedDates}
              onPickDay={(date) => {
                // The earliest round that day — `rounds` already arrives
                // ordered by date then tee time.
                const first = known.find(({ round }) => round.date === date);
                if (!first) return;
                setLitRoundId(first.round.id);
                document
                  .getElementById(`round-${first.round.id}`)
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
            />
            <a className="cta" href="/search">
              Find a tee time
            </a>
          </div>

          <div className="hright">
            {alerts.map(({ round, course, change }) => (
              <div className="alert" role="alert" key={round.id}>
                <b>{course.name}</b>
                <p>{change!.note}</p>
                <div className="calrow">
                  <button
                    type="button"
                    className="linkbtn"
                    onClick={() => dismiss(round.id)}
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))}

            {known.length === 0 ? (
              <p className="sample">
                Nothing booked yet. Find a day that suits you and the round will show up here.
              </p>
            ) : (
              known.map(({ round, course }) => (
                <RoundCard
                  key={round.id}
                  round={round}
                  course={course}
                  highF={highs[round.id]}
                  lit={litRoundId === round.id}
                />
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
