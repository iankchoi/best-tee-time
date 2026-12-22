'use client';

import { useEffect, useRef, useState } from 'react';
import type { Course } from '../../lib/courses/types';
import type { PlaceInfo } from '../../lib/places/client';
import type { DayForecast } from '../../lib/weather/types';
import { formatFitWindow, type FitWindow } from '../../lib/search/fit-window';
import type { SunsetCall } from '../../lib/sunset/heuristic';
import { buildTeeTimes, formatClockTime } from './teeTimes';
import { AerialSchematic, LocationSchematic } from './schematics';

export type CourseViewProps = {
  course: Course;
  place: PlaceInfo;
  /** The search's overall weather status — see CourseCard's identical
   * field for why this, rather than `forecast` alone, decides whether
   * weather-derived numbers are shown. */
  weather: 'ok' | 'beyond-horizon' | 'unavailable';
  forecast: DayForecast | null;
  fit: FitWindow | null;
  sunset: SunsetCall;
  /** Always computable from the course's own coordinates and `date`
   * regardless of weather — sun position needs no forecast — so this is
   * never null even when `forecast` is. */
  civilTwilightEnd: Date;
  /** YYYY-MM-DD, the day the tee-time grid and facts describe. */
  date: string;
};

function starString(rating: number): string {
  const full = Math.max(0, Math.min(5, Math.round(rating)));
  return '★'.repeat(full) + '☆'.repeat(5 - full);
}

function parseLocalDate(dateStr: string): Date {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/** "Saturday, April 17" — shown next to "The day" so a golfer looking
 * at a future search's conditions can see which day this actually is,
 * rather than the page silently assuming today (see task-12 fix
 * round 1: the date now comes from the search, not `new Date()`). */
function formatDayHeading(dateStr: string): string {
  return parseLocalDate(dateStr).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
}

/** Just the weekday, e.g. "Saturday" — used in the no-slots message so
 * it reads correctly for whichever day the search was actually for,
 * not a hardcoded "today" that's wrong for every other day. */
function formatWeekday(dateStr: string): string {
  return parseLocalDate(dateStr).toLocaleDateString('en-US', { weekday: 'long' });
}

/** Matches CourseCard's vocabulary for weather that just hasn't arrived
 * yet (too far out) vs. weather the provider couldn't be reached for at
 * all — the two are worded differently so a golfer doesn't read a
 * network outage as "ask again closer to the date". */
function weatherUnknownLabel(weather: CourseViewProps['weather']): string {
  return weather === 'unavailable' ? 'Weather unavailable' : 'Not yet known';
}

/**
 * The course page: what the course *is* on the left (photo, schematics,
 * star rating, course numbers), what you can do about it on the right
 * (the sunset note, the day's facts, and the tee-time grid). Follows
 * ResultsView's pattern — a plain component taking its data as props,
 * rendered directly in tests without a Next.js router context — which
 * is why "back" uses `window.history.back()` rather than next/navigation.
 */
export function CourseView({
  course,
  place,
  weather,
  forecast,
  fit,
  sunset,
  civilTwilightEnd,
  date,
}: CourseViewProps) {
  // Moves focus to the heading whenever this view describes a different
  // course — the same reasoning as ResultsView's chip-driven refetch:
  // a screen-reader user should hear the new course's name rather than
  // stay parked on a control that no longer describes the screen. Not
  // run on the very first render, matching that same guard.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const hasMounted = useRef(false);
  useEffect(() => {
    if (!hasMounted.current) {
      hasMounted.current = true;
      return;
    }
    headingRef.current?.focus();
  }, [course.id]);

  const [selected, setSelected] = useState<number | null>(null);

  const hasTeeSheet = course.platform !== 'none';
  const slots = hasTeeSheet ? buildTeeTimes(date, civilTwilightEnd, course.holes) : [];
  const unknownLabel = weatherUnknownLabel(weather);

  return (
    <div className="shell">
      <section id="sCourse">
        <div className="topbar">
          <button
            type="button"
            className="back"
            aria-label="Back to results"
            onClick={() => window.history.back()}
          >
            ←
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 ref={headingRef} tabIndex={-1} style={{ fontSize: '1.3rem', margin: 0 }}>
              {course.name}
            </h1>
          </div>
        </div>

        <div className="course-grid">
          <div className="cleft">
            <div className="gallery">
              {place.photoUrl && (
                <div className="hero">
                  <img src={place.photoUrl} alt={`Photo of ${course.name}`} />
                </div>
              )}
              <div className="pair">
                <div className="hero">
                  <AerialSchematic />
                  <div className="holder">Aerial — schematic</div>
                </div>
                <div className="hero">
                  <LocationSchematic town={course.town} />
                  <div className="holder">{course.town}, MA — schematic</div>
                </div>
              </div>
            </div>

            {place.rating !== null && (
              <div className="ratingrow">
                <span className="stars">
                  <span className="s">{starString(place.rating)}</span>
                  {place.rating.toFixed(1)}
                </span>
                {place.ratingCount !== null && (
                  <span className="who">{place.ratingCount.toLocaleString()} ratings</span>
                )}
              </div>
            )}

            <div className="numbers">
              {course.par !== null && (
                <span className="n">
                  Par <b>{course.par}</b>
                </span>
              )}
              {course.yards !== null && (
                <span className="n">
                  <b>{course.yards.toLocaleString()}</b> yards
                </span>
              )}
              {course.slope !== null && (
                <span className="n">
                  Slope <b>{course.slope}</b>
                </span>
              )}
              {course.rating !== null && (
                <span className="n">
                  Rating <b>{course.rating.toFixed(1)}</b>
                </span>
              )}
            </div>
            <p className="sample">{place.attribution}</p>
          </div>

          <div className="cright">
            {sunset.known && sunset.good && (
              <div className="sunnote">
                <b>Good sunset tonight</b>
                <p>{sunset.note}</p>
              </div>
            )}

            <h2>The day — {formatDayHeading(date)}</h2>
            <div className="facts">
              <div className="fact">
                <b>{forecast ? `${Math.round(forecast.highF)}°` : unknownLabel}</b>
                <small>High</small>
              </div>
              <div className="fact">
                <b>{formatClockTime(civilTwilightEnd)}</b>
                <small>Last light</small>
              </div>
              <div className="fact">
                <b>{forecast ? formatFitWindow(fit) : unknownLabel}</b>
                <small>Fits what you asked</small>
              </div>
            </div>

            {hasTeeSheet ? (
              <>
                <h2>Open tee times</h2>
                {slots.length > 0 ? (
                  <div className="slotgrid">
                    {slots.map((slot, i) => (
                      <button
                        key={slot.time.toISOString()}
                        type="button"
                        className="slot"
                        aria-pressed={selected === i}
                        onClick={() => setSelected(i)}
                      >
                        {slot.bestLight && <span className="pick">Best light</span>}
                        <b>{formatClockTime(slot.time)}</b>
                        <small>{`${slot.holes} ${slot.holes === 1 ? 'hole' : 'holes'}`}</small>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="sample">
                    Not enough daylight left on {formatWeekday(date)} to start a round here.
                  </p>
                )}
                {slots.length > 0 && (
                  <div className="stick">
                    <a
                      className="cta"
                      style={{ display: 'block', textAlign: 'center', textDecoration: 'none' }}
                      href={course.bookingUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {selected === null
                        ? 'Open their booking site'
                        : `Book ${formatClockTime(slots[selected].time)} on their site`}
                    </a>
                  </div>
                )}
              </>
            ) : (
              <>
                <h2>Tee times</h2>
                <div className="nosheet">
                  <b>No tee sheet here yet</b>
                  <p>
                    {course.name} books through a system this app cannot read. The weather above
                    is real; the open times are on their own site.
                  </p>
                  <a
                    className="cta"
                    style={{ display: 'block', textAlign: 'center', textDecoration: 'none' }}
                    href={course.bookingUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open their booking site
                  </a>
                </div>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
