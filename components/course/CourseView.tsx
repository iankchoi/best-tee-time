'use client';

import { useEffect, useRef, useState } from 'react';
import type { Course } from '../../lib/courses/types';
import type { PlaceInfo } from '../../lib/places/client';
import type { DayForecast } from '../../lib/weather/types';
import { formatFitWindow, type FitWindow } from '../../lib/search/fit-window';
import type { Quality } from '../../lib/search/quality';
import type { SunsetCall } from '../../lib/sunset/heuristic';
import { buildTeeTimes, formatClockTime } from './teeTimes';
import { AerialSchematic, LocationSchematic } from './schematics';
import { HomeLink, Icon, IconSprite } from '../wizard/icons';
import type { RoundEvent } from '../../lib/rounds/types';
import { icsDataUrl } from '../../lib/calendar/ics';
import { googleCalendarUrl } from '../../lib/calendar/google';

export type CourseViewProps = {
  course: Course;
  place: PlaceInfo;
  /** This course's own forecast-fetch status — see CourseCard's
   * identical field (B5 in the fix-wave report) for why this, rather
   * than a search-wide aggregate, decides whether weather-derived
   * numbers are shown. The course page's own search always has exactly
   * one row (it searches a 1-mile radius centered on the course
   * itself), so this already agrees with the aggregate in practice —
   * it's named to match CourseCard rather than because the two can
   * disagree here. */
  weather: 'ok' | 'beyond-horizon' | 'unavailable' | 'no-courses';
  forecast: DayForecast | null;
  fit: FitWindow | null;
  sunset: SunsetCall;
  /** Always computable from the course's own coordinates and `date`
   * regardless of weather — sun position needs no forecast — so this is
   * never null even when `forecast` is. */
  civilTwilightEnd: Date;
  /** YYYY-MM-DD, the day the tee-time grid and facts describe. */
  date: string;
  /** The search's own condition and temperature floor, used to dim a
   * tee-time slot that fails them (see B2 in the fix-wave report).
   * Default to "nothing is ever dimmed" so a caller that doesn't pass
   * these (e.g. an older test fixture) sees the same grid as before
   * this fix. */
  minQuality?: Quality;
  minTempF?: number;
  /** The holes the golfer actually asked for (9 or 18) — the tee-time
   * grid is built for `Math.min(course.holes, requestedHoles)`, not
   * always the course's full holes, so a 9-hole request doesn't get an
   * 18-hole best-light calculation (see A4 in the fix-wave report).
   * Defaults to 18 — no additional restriction beyond the course's own
   * holes and the 18-hole round cap buildTeeTimes already applies. */
  requestedHoles?: 9 | 18;
  /** The group size the golfer asked for, recorded on the calendar event
   * and (once booked) on the round itself. Defaults to a foursome,
   * matching DEFAULT_PREFS. */
  players?: 1 | 2 | 3 | 4;
  /** The current moment, used only to floor the tee-time grid's first
   * slot when `date` is today (see A1). Defaults to not flooring. */
  now?: Date;
};

/** "14:20" from a Date, in local time — the form RoundEvent stores. */
function toTeeTime(at: Date): string {
  return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
}

/** Whether `date` is a real calendar day. The course page takes it from
 * the query string, where a stale bookmark or a hand-typed URL can put
 * anything; an unchecked value reaches the calendar builders and comes
 * out as `DTSTART;TZID=America/New_York:NaNNaNNaNTNaNNaNNaN` in a file
 * the golfer would download without noticing. */
function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const at = new Date(year, month - 1, day);
  return at.getFullYear() === year && at.getMonth() === month - 1 && at.getDate() === day;
}

/** Whether a typed tee time is a complete, real time of day. A partially
 * typed "08:" must produce no calendar links at all rather than an event
 * at some guessed hour. */
function isCompleteTeeTime(value: string): boolean {
  const match = value.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return false;
  const [, hours, minutes] = match;
  return Number(hours) <= 23 && Number(minutes) <= 59;
}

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
 * network outage as "ask again closer to the date". ('no-courses' can't
 * actually reach this page — see CourseViewProps's doc comment — but is
 * included so the label is still sensible if it somehow did.) */
function weatherUnknownLabel(weather: CourseViewProps['weather']): string {
  return weather === 'unavailable' ? 'Weather unavailable' : 'Not yet known';
}

/**
 * "Good sunset tonight" / "Good sunset tomorrow evening" / "Good sunset
 * <Weekday> evening" — the sunset heading must describe the day this
 * page is actually showing, not always claim to be about tonight (see
 * A5 in the fix-wave report / the spec's "the sunset note describes the
 * selected play day, not tonight"). Computed from the real wall clock
 * rather than threaded down from the server, matching how `sunset.note`
 * itself is already phrased server-side in search.ts.
 */
function sunsetHeading(dateStr: string): string {
  const target = parseLocalDate(dateStr);
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daysAhead = Math.round((target.getTime() - todayStart.getTime()) / 86400000);

  if (daysAhead <= 0) return 'Good sunset tonight';
  if (daysAhead === 1) return 'Good sunset tomorrow evening';
  return `Good sunset ${formatWeekday(dateStr)} evening`;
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
  minQuality,
  minTempF,
  requestedHoles = 18,
  players = 4,
  now,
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
  // The tee time typed by hand at a course with no readable tee sheet.
  // Every seeded course is currently in that state, so this — not the
  // slot grid — is how a round reaches the app today.
  const [handTime, setHandTime] = useState('');
  // Whether the golfer has been out to the booking site. The app prompts
  // on return from the deep link rather than polling the platform's
  // reservations, so picking a slot is browsing and following the link
  // is the only signal that a booking might have happened.
  const [wentToBook, setWentToBook] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');

  const hasTeeSheet = course.platform !== 'none';
  // Capped to what was actually asked for (A4) — a 9-hole request on an
  // 18-hole course shouldn't have its best-light slot computed as if
  // the round were 18.
  const roundHoles = Math.min(course.holes, requestedHoles);
  const slots = hasTeeSheet
    ? buildTeeTimes(date, civilTwilightEnd, roundHoles, {
        now,
        forecastHours: forecast?.hours ?? [],
        minQuality,
        minTempF,
      })
    : [];
  const unknownLabel = weatherUnknownLabel(weather);

  // The round the golfer has settled on, from whichever of the two
  // routes this course offers: a slot off the grid, or a time typed by
  // hand. Null until one of them yields a complete time — a calendar
  // link built from a half-typed hour would export the wrong event.
  const teeTime = hasTeeSheet
    ? selected !== null
      ? toTeeTime(slots[selected].time)
      : null
    : isCompleteTeeTime(handTime)
      ? handTime
      : null;

  const roundEvent: RoundEvent | null =
    teeTime === null || !isCalendarDate(date)
      ? null
      : {
          courseId: course.id,
          date,
          teeTime,
          players,
          // roundHoles is min(course.holes, requested), so a 27- or
          // 36-hole course lands on 18; a 9-hole course on 9.
          holes: roundHoles >= 18 ? 18 : 9,
        };

  // At a course with no readable tee sheet the typed time *is* the
  // confirmation — the golfer is answering "booked one already?" — so
  // there is no link to have followed first.
  const canRecord =
    roundEvent !== null && (hasTeeSheet && course.bookingUrl !== null ? wentToBook : true);

  async function recordRound() {
    if (!roundEvent) return;
    setSaveState('saving');
    try {
      const res = await fetch('/api/rounds', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(roundEvent),
      });
      setSaveState(res.ok ? 'saved' : 'failed');
    } catch {
      setSaveState('failed');
    }
  }

  const recordRow = canRecord && (
    <div className="calrow">
      {saveState === 'saved' ? (
        <p className="sample">Saved — it&rsquo;s on your home screen now.</p>
      ) : (
        <>
          <button
            type="button"
            className="linkbtn"
            disabled={saveState === 'saving'}
            onClick={recordRound}
          >
            <Icon name="check" size={15} />
            I booked this
          </button>
          {saveState === 'failed' && (
            <p className="sample">Could not save that round. Try again?</p>
          )}
        </>
      )}
    </div>
  );

  const calendarRow = roundEvent && (
    <div className="calrow">
      <a className="linkbtn" href={icsDataUrl(roundEvent, course)} download={`${course.id}.ics`}>
        <Icon name="cal" size={15} />
        Add to Apple Calendar
      </a>
      <a
        className="linkbtn"
        href={googleCalendarUrl(roundEvent, course)}
        target="_blank"
        rel="noreferrer"
      >
        <Icon name="cal" size={15} />
        Add to Google Calendar
      </a>
    </div>
  );

  return (
    <div className="shell">
      {/* the sprite must be present for <use href="#i-…"> to resolve,
          same as ResultsView */}
      <IconSprite />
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
          <HomeLink />
        </div>

        <div className="course-grid">
          <div className="cleft">
            <div className="gallery">
              {/* The photo slot always occupies its place in the layout. Every
                  course currently has placeId: null, so dropping the slot
                  entirely left the page with two tiles instead of three and a
                  lopsided left column. The empty state says why rather than
                  pretending the course has no photograph. */}
              {place.photoUrl ? (
                <div className="hero">
                  <img src={place.photoUrl} alt={`Photo of ${course.name}`} />
                </div>
              ) : (
                <div className="hero">
                  <div className="photo-empty">
                    <Icon name="pin" size={26} />
                    <span>No photo yet</span>
                  </div>
                  {/* deliberately avoids the word the attribution line uses,
                      so a test asserting attribution is present stays precise */}
                  <div className="holder">Needs an API key and a place id for this course</div>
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
                <b>{sunsetHeading(date)}</b>
                <p>{sunset.note}</p>
              </div>
            )}

            <h2>The day — {formatDayHeading(date)}</h2>
            <div className="facts">
              <div className="fact">
                <span className="facthead">
                  <Icon name="temp" size={15} />
                  <small>High</small>
                </span>
                <b>{forecast ? `${Math.round(forecast.highF)}°` : unknownLabel}</b>
              </div>
              <div className="fact">
                <span className="facthead">
                  <Icon name="dusk" size={15} />
                  <small>Last light</small>
                </span>
                <b>{formatClockTime(civilTwilightEnd)}</b>
              </div>
              <div className="fact">
                <span className="facthead">
                  <Icon name="check" size={15} />
                  <small>Fits what you asked</small>
                </span>
                <b>{forecast ? formatFitWindow(fit) : unknownLabel}</b>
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
                        className={`slot${slot.dim ? ' dim' : ''}`}
                        aria-pressed={selected === i}
                        onClick={() => setSelected(i)}
                      >
                        {slot.bestLight && <span className="pick">Best light</span>}
                        <b>{formatClockTime(slot.time)}</b>
                        <small>
                          {slot.tempF !== null && `${Math.round(slot.tempF)}° · `}
                          {slot.holes} {slot.holes === 1 ? 'hole' : 'holes'}
                        </small>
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
                    {course.bookingUrl !== null && (
                      <a
                        className="cta"
                        href={course.bookingUrl}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => setWentToBook(true)}
                      >
                        {selected === null
                          ? 'Open their booking site'
                          : `Book ${formatClockTime(slots[selected].time)} on their site`}
                      </a>
                    )}
                    {recordRow}
                    {calendarRow}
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
                  {course.bookingUrl !== null && (
                    <a className="cta" href={course.bookingUrl} target="_blank" rel="noreferrer">
                      Open their booking site
                    </a>
                  )}
                  {/* Booked on their site? Tell the app what time, and the
                      round can be watched and put in a calendar like any
                      other. This is the spec's "entered by hand", and it
                      is the only route open at every course seeded so
                      far. */}
                  <b>Booked one already?</b>
                  <label className="vh" htmlFor="handTime">
                    Tee time
                  </label>
                  <input
                    id="handTime"
                    type="time"
                    className="textin"
                    value={handTime}
                    onChange={(e) => setHandTime(e.target.value)}
                  />
                </div>
                {recordRow}
                {calendarRow}
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
