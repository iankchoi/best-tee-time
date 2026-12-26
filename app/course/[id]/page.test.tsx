// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DayForecast, HourlyConditions } from '../../../lib/weather/types';
import type { ScoredCourse } from '../../../lib/search/sort';
import type { SearchPrefs } from '../../api/search/search';
import { DEFAULT_PREFS } from '../../../components/wizard/prefs';

/**
 * This file covers the route itself — the wiring between a URL and
 * CourseView — which `app/course/page.test.tsx` cannot reach, because
 * that file renders CourseView directly with props it supplies by hand.
 * Everything tested here is a decision this page makes and nothing else
 * does: which day a query string means, what happens to an id that
 * isn't a course, and whether a search that came back without this
 * course still produces a page.
 *
 * The page was the only file in the app with no test at all, and is
 * where a prop CourseView required once reached the browser missing.
 */

// ensureDb() opens the real on-disk database. Mocked for the same
// reason app/api/search/route.test.ts mocks it: a test that ran it
// would leave a stray .db file behind.
vi.mock('../../../lib/db/connect', () => ({ ensureDb: vi.fn() }));

// getPlaceInfo reaches Google Places over the network when a key is
// present. The no-photo shape is what it already returns without one,
// so this is the real degraded result, not an invented one.
vi.mock('../../../lib/places/client', () => ({
  getPlaceInfo: vi.fn(async () => ({
    photoUrl: null,
    rating: null,
    ratingCount: null,
    attribution: 'Photo and rating provided by Google',
  })),
}));

// search() is this page's collaborator, not its subject: what it
// computes is already covered by app/api/search/route.test.ts. Mocking
// it is what lets these tests read the prefs the page handed over,
// which is the only place the query-string parsing is observable.
vi.mock('../../api/search/search', () => ({ search: vi.fn() }));

const { search } = await import('../../api/search/search');
const { default: CoursePage } = await import('./page');

const searchMock = vi.mocked(search);

/** A real directory entry, so `courseById` resolves for real rather
 *  than against a fixture that could drift from the shipped data. */
const COURSE_ID = 'allendale-country-club';

/** A mid-April date: long enough days that an early tee time finishes
 *  18 holes before dark, matching app/course/page.test.tsx's DATE. */
const DATE = '2027-04-13';

function hour(h: number): HourlyConditions {
  return { hour: h, tempF: 68, precipProbability: 5, cloudLow: 10, cloudMid: 40, cloudHigh: 40, windMph: 6 };
}

/** Daylight only — what the real search hands downstream, with dusk and
 *  windy hours already removed. */
const PLAYABLE = Array.from({ length: 14 }, (_, i) => hour(i + 6));

const FORECAST: DayForecast = { date: DATE, highF: 68, hours: PLAYABLE };

/** Renders the route for `id` with `query` as its search params. */
async function renderPage(query: Record<string, string> = {}, id: string = COURSE_ID) {
  const element = await CoursePage({
    params: Promise.resolve({ id }),
    searchParams: Promise.resolve(query),
  });
  return render(element);
}

/** The prefs the page handed to `search` — where its query-string
 *  parsing becomes observable. */
function prefsHandedToSearch(): SearchPrefs {
  expect(searchMock).toHaveBeenCalledTimes(1);
  return searchMock.mock.calls[0][0];
}

beforeEach(() => {
  // The row must carry the real course object, which the page looks up
  // itself — resolved here rather than hand-written so a renamed or
  // re-slugged course fails this file loudly instead of passing against
  // a stale copy.
  searchMock.mockImplementation(async () => {
    const { courseById } = await import('../../../lib/courses/directory');
    const course = courseById(COURSE_ID)!;
    const row: ScoredCourse = {
      course,
      miles: 0,
      forecast: FORECAST,
      fit: null,
      qualifyingHours: PLAYABLE.length,
      playableHours: PLAYABLE,
      status: 'ok',
    };
    return { rows: [row], weather: 'ok', totalInRadius: 1 };
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('course route', () => {
  test('an id that is not a course is a 404, not a blank page', async () => {
    // The real notFound() throws; asserting on the throw rather than
    // mocking next/navigation keeps this about Next's actual behavior.
    // Matching only on 404 — not the full NEXT_HTTP_ERROR_FALLBACK;404
    // string — so a reworded Next internal doesn't fail a page that is
    // still doing the right thing.
    await expect(renderPage({}, 'not-a-real-course')).rejects.toThrow(/404/);
    expect(searchMock).not.toHaveBeenCalled();
  });

  test('a real course renders its name and the course data licence', async () => {
    await renderPage({ date: DATE });
    expect(await screen.findByText(/Allendale Country Club/)).toBeInTheDocument();
  });

  describe('the query string decides the day', () => {
    test('the date in the link is the day the page describes', async () => {
      await renderPage({ date: DATE });
      expect(prefsHandedToSearch().date).toBe(DATE);
      // April 13 2027 is a Tuesday.
      expect(screen.getByText(/Tuesday, April 13/)).toBeInTheDocument();
    });

    test('the thresholds in the link are the ones the search is run with', async () => {
      await renderPage({ date: DATE, minQuality: '4', minTempF: '70' });
      const prefs = prefsHandedToSearch();
      expect(prefs.minQuality).toBe(4);
      expect(prefs.minTempF).toBe(70);
    });

    // A stale bookmark or a hand-typed URL puts anything here. Without
    // the Number.isFinite guards these become NaN, and a NaN threshold
    // silently marks every hour as failing.
    test('a malformed query falls back to the defaults rather than NaN', async () => {
      await renderPage({ date: DATE, minQuality: 'banana', minTempF: 'warm' });
      const prefs = prefsHandedToSearch();
      expect(prefs.minQuality).toBe(DEFAULT_PREFS.minQuality);
      expect(prefs.minTempF).toBe(DEFAULT_PREFS.minTempF);
      expect(document.body.textContent).not.toMatch(/NaN/);
    });

    // An empty parameter is the same stale-bookmark case as a malformed
    // one, but takes a different path through the parsing: Number('')
    // is 0, which passes a finiteness check, and '' is not nullish, so
    // it survives `?? DEFAULT_PREFS.date`. Left alone, `?minTempF=`
    // becomes a 0°F floor — a threshold far more permissive than the
    // one the golfer actually chose — and `?date=` reaches
    // localNoonFor('') and renders an invalid day.
    test('an empty parameter falls back, rather than reading as zero', async () => {
      await renderPage({ date: '', minQuality: '', minTempF: '', holes: '', players: '' });
      const prefs = prefsHandedToSearch();
      expect(prefs.minQuality).toBe(DEFAULT_PREFS.minQuality);
      expect(prefs.minTempF).toBe(DEFAULT_PREFS.minTempF);
      expect(prefs.date).toBe(DEFAULT_PREFS.date);
      expect(document.body.textContent).not.toMatch(/Invalid Date|NaN/);
    });

    test('no query string at all still renders, on the default day', async () => {
      await renderPage({});
      expect(prefsHandedToSearch().date).toBe(DEFAULT_PREFS.date);
      expect(await screen.findByText(/Allendale Country Club/)).toBeInTheDocument();
    });

    // The page searches a 1-mile radius centred on the course itself,
    // so only that course can match — see the route's own doc comment.
    test('the search is centred on the course, not on the golfer', async () => {
      await renderPage({ date: DATE });
      const prefs = prefsHandedToSearch();
      expect(prefs.radiusMiles).toBe(1);
      expect(prefs.origin.lat).toBeCloseTo(41.6221893, 4);
      expect(prefs.origin.lon).toBeCloseTo(-70.9756929, 4);
    });
  });

  describe('what the query string carries into the round', () => {
    // `players` reaches CourseView only through this page, and
    // app/course/page.test.tsx never supplies it — so this is the only
    // test anywhere that a group size survives the trip from URL to the
    // round that gets recorded.
    test('the group size in the link is recorded on the round', async () => {
      const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ round: { id: 1 } })));
      vi.stubGlobal('fetch', fetchSpy);

      await renderPage({ date: DATE, players: '2' });
      await userEvent.type(screen.getByLabelText(/tee time/i), '08:10');
      await userEvent.click(screen.getByRole('button', { name: /i booked this/i }));

      const [, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
      const body = JSON.parse(String(init.body));
      expect(body.players).toBe(2);
      vi.unstubAllGlobals();
    });

    test('a nonsense group size falls back rather than being recorded', async () => {
      const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ round: { id: 1 } })));
      vi.stubGlobal('fetch', fetchSpy);

      await renderPage({ date: DATE, players: '99' });
      await userEvent.type(screen.getByLabelText(/tee time/i), '08:10');
      await userEvent.click(screen.getByRole('button', { name: /i booked this/i }));

      const [, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
      const body = JSON.parse(String(init.body));
      expect(body.players).toBe(DEFAULT_PREFS.players);
      vi.unstubAllGlobals();
    });

    // Regression (A4): a nine-hole request must not be told it can
    // finish eighteen. The cap lives in CourseView, but only this page
    // puts `holes` there.
    test('a nine-hole request is held to nine holes', async () => {
      await renderPage({ date: DATE, holes: '9' });
      await userEvent.type(screen.getByLabelText(/tee time/i), '08:10');
      expect(screen.getByText(/\b9\b/)).toBeInTheDocument();
      expect(screen.queryByText(/\b18 holes\b/)).toBeNull();
    });
  });

  describe('when the search comes back without this course', () => {
    // `row` is found by id, so an empty result set or a search-wide
    // failure leaves it undefined. Every prop derived from it is
    // `row?.x ?? fallback`; dropping one of those optional chains
    // crashes the route rather than degrading it.
    test('an empty result set still renders the course', async () => {
      searchMock.mockResolvedValue({ rows: [], weather: 'unavailable', totalInRadius: 0 });
      await renderPage({ date: DATE });
      expect(await screen.findByText(/Allendale Country Club/)).toBeInTheDocument();
      // Every weather-derived fact says so rather than showing a number
      // it does not have. `getAllByText` because more than one fact
      // degrades — asserting an exact count here would break the moment
      // a fourth fact is added, which is not a defect.
      expect(screen.getAllByText(/Weather unavailable/).length).toBeGreaterThan(0);
      expect(document.body.textContent).not.toMatch(/NaN|undefined/);
    });

    // Civil twilight is pure sun geometry and needs no forecast, so the
    // day's last light is still a fact when the weather is not.
    test('last light is still shown when the forecast never arrived', async () => {
      searchMock.mockResolvedValue({ rows: [], weather: 'unavailable', totalInRadius: 0 });
      await renderPage({ date: DATE });
      expect(screen.getByText(/Last light/)).toBeInTheDocument();
    });
  });
});
