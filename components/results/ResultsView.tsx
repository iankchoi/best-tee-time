'use client';

import { useEffect, useRef, useState } from 'react';
import { HomeLink, Icon, IconSprite } from '../wizard/icons';
import type { Quality } from '../../lib/search/quality';
import type { SortKey } from '../../lib/search/sort';
import type { SearchResponse } from '../../app/api/search/search';
import { CourseCard } from './CourseCard';
import { partition, type Filters } from '../../lib/search/match';
import { TEMP_OPTIONS, formatTempFloor } from '../wizard/prefs';
import { COURSE_DATA_ATTRIBUTION, COURSE_DATA_ATTRIBUTION_URL } from '../../lib/courses/attribution';

export type ResultsPrefs = {
  origin: { lat: number; lon: number; label: string };
  radiusMiles: number;
  date: string;
  minQuality: Quality;
  minTempF: number;
  /** The holes the wizard's "who" step asked for. Not an editable chip
   * here (see the module doc below), but carried through so CourseCard
   * can forward it to /course/[id] — see A4 in the fix-wave report.
   * Optional because it's purely a pass-through of whatever the wizard
   * sent; a stale/bookmarked results link without it just means the
   * course page falls back to its own 18-hole default. */
  holes?: 9 | 18;
  /** The group size the wizard's "who" step asked for, carried through
   * for the same reason as `holes`: the course page records it on a
   * round and on its calendar event, and has no other way to know it.
   * Optional on the same terms — a link without it falls back to the
   * course page's own default. */
  players?: 1 | 2 | 3 | 4;
};

type Props = {
  initialPrefs: ResultsPrefs;
  initialData: SearchResponse;
};

const RADIUS_OPTIONS = [10, 25, 50, 75];

const CONDITION_OPTIONS: { value: Quality; label: string; icon: 'sun' | 'cloud' | 'rain' }[] = [
  { value: 3, label: 'Sunny and dry', icon: 'sun' },
  { value: 1, label: 'Dry is enough', icon: 'cloud' },
  { value: 0, label: 'Anything playable', icon: 'rain' },
];


const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'distance', label: 'Distance' },
  { value: 'hours', label: 'Qualifying hours' },
  { value: 'temperature', label: 'Temperature' },
  // 'rating' sorts by the USGA course rating (difficulty, scaled to par
  // and the tees played), not a Google star rating — descending order
  // puts the hardest course first. "Rating" alone reads as "best
  // first", so the control is labelled for what it actually sorts by
  // rather than re-plumbed to Google stars, which would need place ids
  // this directory doesn't have yet (see B3 in the fix-wave report).
  { value: 'rating', label: 'Course rating (difficulty)' },
];

type EditingChip = 'where' | 'what' | 'temp' | null;

function buildQuery(prefs: ResultsPrefs, sort: SortKey): string {
  const params = new URLSearchParams({
    lat: String(prefs.origin.lat),
    lon: String(prefs.origin.lon),
    radiusMiles: String(prefs.radiusMiles),
    date: prefs.date,
    minQuality: String(prefs.minQuality),
    minTempF: String(prefs.minTempF),
    sort,
  });
  return params.toString();
}

/**
 * The results screen's interactive shell: editable chips for the
 * preferences that actually change what comes back (distance,
 * conditions, temperature floor), a sort control beside them, a
 * reconciling count line, and a card per course. Players and holes are
 * deliberately not editable chips here — this plan's search doesn't
 * filter on either yet (no availability adapter exists), so a chip for
 * them would imply a control that does nothing.
 *
 * Follows SearchWizard's pattern: plain component taking its data as
 * props, so it can be rendered directly in tests without a Next.js
 * router context — see app/results/page.test.tsx.
 */
export function ResultsView({ initialPrefs, initialData }: Props) {
  const [prefs, setPrefs] = useState(initialPrefs);
  const [sort, setSort] = useState<SortKey>('distance');
  const [data, setData] = useState(initialData);
  const [editing, setEditing] = useState<EditingChip>(null);
  // The radius the rows on screen were fetched for. Narrowing below it
  // is free; going past it needs the server.
  const [fetchedRadius, setFetchedRadius] = useState(initialPrefs.radiusMiles);
  const [openGroup, setOpenGroup] = useState<'none' | 'unfit' | 'unknown'>('none');
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [hideError, setHideError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Moves focus to the heading whenever a chip edit replaces the list —
  // this screen's equivalent of SearchWizard's step transitions, and the
  // same reason: a screen-reader user should hear "Courses that fit"
  // again rather than stay parked on a now-stale preset button. Not run
  // on the very first render, matching SearchWizard's guard, since
  // nothing has "changed" yet on initial mount.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const hasMounted = useRef(false);
  useEffect(() => {
    if (!hasMounted.current) {
      hasMounted.current = true;
      return;
    }
    headingRef.current?.focus();
  }, [data]);

  // Guards against a slow, now-stale request overwriting a faster, later
  // one: every call to refetch both aborts whatever request preceded it
  // (so a real browser stops waiting on bytes nobody wants anymore) and
  // claims a new, monotonically increasing request id. The id is checked
  // again after each await, which is what actually decides whether a
  // response is allowed to reach `setData` — it doesn't depend on the
  // abort firing, so it holds even against a fetch stand-in (real or
  // mocked) that ignores AbortSignal entirely.
  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function refetch(nextPrefs: ResultsPrefs, nextSort: SortKey) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestId = ++requestIdRef.current;

    setError(null);
    try {
      const response = await fetch(`/api/search?${buildQuery(nextPrefs, nextSort)}`, {
        signal: controller.signal,
      });
      if (requestId !== requestIdRef.current) return; // superseded while in flight

      if (!response.ok) {
        setError("Couldn't update the list just now. Try again.");
        return;
      }

      const next = (await response.json()) as SearchResponse;
      if (requestId !== requestIdRef.current) return; // superseded while the body was arriving

      setData(next);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return; // intentional, not a failure
      if (requestId !== requestIdRef.current) return;
      setError("Couldn't update the list just now. Try again.");
    }
  }

  /**
   * Narrowing is free; widening is not.
   *
   * The server returned every course out to the radius that was asked
   * for, so pulling the slider in is a filter over data already here.
   * Pushing it out is a genuinely different set of courses and has to
   * be fetched — the one control on this screen that still waits.
   */
  function changeRadius(radiusMiles: number) {
    const widening = radiusMiles > fetchedRadius;
    const next = { ...prefs, radiusMiles };
    setPrefs(next);
    if (widening) {
      setFetchedRadius(radiusMiles);
      void refetch(next, sort);
    }
  }

  // Conditions and temperature never go back to the server: every row
  // carries the hours, and `partition` re-decides them here.
  function changeQuality(minQuality: Quality) {
    setPrefs({ ...prefs, minQuality });
  }

  function changeTemp(minTempF: number) {
    setPrefs({ ...prefs, minTempF });
  }

  function changeSort(nextSort: SortKey) {
    setSort(nextSort);
    void refetch(prefs, nextSort);
  }

  function toggleEditing(chip: Exclude<EditingChip, null>) {
    setEditing((current) => (current === chip ? null : chip));
  }

  // Re-decided here rather than on the server, which is what makes a
  // chip change instant.
  const filters: Filters = {
    minQuality: prefs.minQuality,
    minTempF: prefs.minTempF,
    maxMiles: prefs.radiusMiles,
  };
  // A hidden course is gone from the screen entirely — not in the
  // didn't-fit group, and not in the count. Hiding answers "this record
  // is wrong", which is a different question from "not today".
  const visible = data.rows.filter((r) => !hidden.has(r.course.id));
  const { fits, doesNotFit, unknown } = partition(visible, filters);
  const inRadius = visible.length;

  /**
   * Takes a course out of the list and tells the server.
   *
   * Deliberately not optimistic, unlike dismissing an alert: a course
   * that disappears here and comes back on the next search is worse than
   * one that never disappeared, because the golfer would stop trusting
   * the control.
   */
  async function hide(courseId: string, nextHidden = true) {
    setHideError(null);
    try {
      const response = await fetch('/api/courses/hidden', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ courseId, hidden: nextHidden }),
      });
      if (!response.ok) {
        setHideError("Couldn't hide that course just now.");
        return;
      }
    } catch {
      setHideError("Couldn't hide that course just now.");
      return;
    }

    setHidden((prev) => {
      const next = new Set(prev);
      if (nextHidden) next.add(courseId);
      else next.delete(courseId);
      return next;
    });
  }

  /** Un-hides everything, on the server as well as here — local-only
   *  would leave them hidden on the next search with nothing admitting
   *  it. */
  async function showHiddenAgain() {
    await Promise.all([...hidden].map((courseId) => hide(courseId, false)));
  }

  const locationLabel = prefs.origin.label || 'Massachusetts';
  const condition = CONDITION_OPTIONS.find((c) => c.value === prefs.minQuality);

  return (
    <div className="shell">
      <IconSprite />
      <section id="sResults">
        <div className="topbar">
          <div>
            <h1 ref={headingRef} tabIndex={-1} style={{ fontSize: '1.3rem', margin: 0 }}>
              Courses that fit
            </h1>
          </div>
          <HomeLink />
        </div>

        <div className="adjust">
          <p className="adjlabel">What you asked for — tap to change</p>
          <div className="chips">
            <button
              type="button"
              className="chip"
              aria-expanded={editing === 'where'}
              onClick={() => toggleEditing('where')}
            >
              <span className="ci">
                <Icon name="pin" size={16} />
              </span>
              {locationLabel} · {prefs.radiusMiles} mi
            </button>
            <button
              type="button"
              className="chip"
              aria-expanded={editing === 'what'}
              onClick={() => toggleEditing('what')}
            >
              <span className="ci">
                <Icon name={condition?.icon ?? 'cloud'} size={16} />
              </span>
              {condition?.label ?? 'Conditions'}
            </button>
            <button
              type="button"
              className="chip"
              aria-expanded={editing === 'temp'}
              onClick={() => toggleEditing('temp')}
            >
              {formatTempFloor(prefs.minTempF)}
            </button>
          </div>

          {editing === 'where' && (
            <div className="editor">
              <h3>How far would you drive?</h3>
              <div className="opts two">
                {RADIUS_OPTIONS.map((miles) => (
                  <button
                    key={miles}
                    type="button"
                    className="opt center"
                    aria-pressed={miles === prefs.radiusMiles}
                    onClick={() => changeRadius(miles)}
                  >
                    {miles} mi
                  </button>
                ))}
              </div>
            </div>
          )}

          {editing === 'what' && (
            <div className="editor">
              <h3>Conditions</h3>
              <div className="opts">
                {CONDITION_OPTIONS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    className="opt"
                    aria-pressed={c.value === prefs.minQuality}
                    onClick={() => changeQuality(c.value)}
                  >
                    <span className="lead">
                      <Icon name={c.icon} size={22} />
                    </span>
                    <span className="txt">{c.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {editing === 'temp' && (
            <div className="editor">
              <h3>Warmer than</h3>
              <div className="opts three">
                {TEMP_OPTIONS.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    className="opt center"
                    aria-pressed={t.value === prefs.minTempF}
                    onClick={() => changeTemp(t.value)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="sortrow">
            <label htmlFor="resultsSort" className="adjlabel" style={{ margin: 0 }}>
              Sort by
            </label>
            <select id="resultsSort" value={sort} onChange={(e) => changeSort(e.target.value as SortKey)}>
              {SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {hideError && (
          <div className="alert" role="alert">
            <p>{hideError}</p>
          </div>
        )}

        {error && (
          <div className="alert" role="alert">
            <p>{error}</p>
          </div>
        )}

        {data.rows.length === 0 ? (
          <p className="empty">
            Nothing within {prefs.radiusMiles} miles of {locationLabel}. Widen the distance above.
          </p>
        ) : (
          <>
            {/* A single text node, deliberately not wrapping the count in
                a <b> for emphasis: testing-library's getByText only reads
                an element's own direct text-node children, not full
                recursive textContent, so splitting this across elements
                would make "8 within 50 miles" unmatchable as one phrase. */}
            <p className="count">
              {inRadius} within {prefs.radiusMiles} miles of {locationLabel}.
            </p>
            {fits.length > 0 && <p className="count">{fits.length} fit.</p>}

            {fits.length === 0 && (
              <p className="empty">
                None of the {inRadius} courses within {prefs.radiusMiles} miles fit what you asked
                for. Loosen the conditions or the temperature above.
              </p>
            )}

            <div className="clist">
              {fits.map((row) => (
                <CourseCard key={row.course.id} row={row} prefs={prefs} onHide={hide} />
              ))}
            </div>

            {doesNotFit.length > 0 && (
              <>
                <button
                  type="button"
                  className="linkbtn"
                  aria-expanded={openGroup === 'unfit'}
                  onClick={() => setOpenGroup(openGroup === 'unfit' ? 'none' : 'unfit')}
                >
                  {doesNotFit.length} that didn&rsquo;t fit
                </button>
                {openGroup === 'unfit' && (
                  <div className="clist">
                    {doesNotFit.map((row) => (
                      <CourseCard key={row.course.id} row={row} prefs={prefs} onHide={hide} />
                    ))}
                  </div>
                )}
              </>
            )}

            {unknown.length > 0 && (
              <>
                <button
                  type="button"
                  className="linkbtn"
                  aria-expanded={openGroup === 'unknown'}
                  onClick={() => setOpenGroup(openGroup === 'unknown' ? 'none' : 'unknown')}
                >
                  {unknown.length} with weather not known yet
                </button>
                {openGroup === 'unknown' && (
                  <div className="clist">
                    {unknown.map((row) => (
                      <CourseCard key={row.course.id} row={row} prefs={prefs} onHide={hide} />
                    ))}
                  </div>
                )}
              </>
            )}
          </>
        )}

        {hidden.size > 0 && (
          <p className="count">
            {hidden.size} hidden.{' '}
            <button type="button" className="linkbtn" onClick={() => void showHiddenAgain()}>
              Show them again
            </button>
          </p>
        )}

        <p className="sample">
          <a href={COURSE_DATA_ATTRIBUTION_URL} target="_blank" rel="noreferrer">
            {COURSE_DATA_ATTRIBUTION}
          </a>
        </p>
      </section>
    </div>
  );
}
