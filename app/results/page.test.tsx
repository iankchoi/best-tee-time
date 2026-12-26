// @vitest-environment jsdom
import { afterEach, describe, test, expect, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Course, Platform } from '../../lib/courses/types';
import type { DayForecast, HourlyConditions } from '../../lib/weather/types';
import type { ScoredCourse } from '../../lib/search/sort';
import type { SearchResponse } from '../api/search/search';
import { ResultsView, type ResultsPrefs } from '../../components/results/ResultsView';

afterEach(() => {
  vi.unstubAllGlobals();
});

let courseCounter = 0;

/** A ScoredCourse with sensible, fully-populated defaults — mild, dry,
 * comfortably within whatever quality/temperature floor a test cares
 * about — so each test only has to override what it's actually testing. */
function makeRow(overrides: Partial<ScoredCourse> = {}): ScoredCourse {
  courseCounter++;
  const hour = (h: number): HourlyConditions => ({
    hour: h,
    tempF: 68,
    precipProbability: 5,
    cloudLow: 10,
    cloudMid: 10,
    cloudHigh: 10,
    windMph: 6,
  });
  const course: Course = {
    id: `course-${courseCounter}`,
    name: `Course ${courseCounter}`,
    town: 'Concord',
    lat: 42.46,
    lon: -71.35,
    holes: 18,
    par: 72,
    yards: 6500,
    slope: 130,
    rating: 72.5,
    placeId: null,
    bookingUrl: 'https://example.com',
    platform: 'chronogolf' as Platform,
    access: 'public',
    sourceId: null,
  };
  const forecast: DayForecast = {
    date: '2027-04-13',
    highF: 68,
    hours: Array.from({ length: 24 }, (_, h) => hour(h)),
  };
  return {
    course,
    miles: 10,
    forecast,
    fit: { fromHour: 11, toHour: 17, intermittent: false },
    qualifyingHours: 6,
    // Daylight hours; the browser re-decides what fits from these.
    playableHours: Array.from({ length: 13 }, (_, i) => hour(i + 6)),
    status: 'ok',
    ...overrides,
  };
}

const BASE_PREFS: ResultsPrefs = {
  origin: { lat: 42.46, lon: -71.35, label: 'Concord' },
  radiusMiles: 25,
  date: '2027-04-13',
  minQuality: 3,
  minTempF: 55,
  holes: 9,
  players: 2,
};

const UNKNOWN_SUNSET = { known: false as const, reason: 'unavailable' as const };

function renderResults(data: Partial<SearchResponse>) {
  const rows = data.rows ?? [];
  const full: SearchResponse = {
    rows,
    totalInRadius: data.totalInRadius ?? rows.length,
    weather: data.weather ?? 'ok',
    sunset: data.sunset ?? UNKNOWN_SUNSET,
  };
  return render(<ResultsView initialPrefs={BASE_PREFS} initialData={full} />);
}

// 5 rows at 25 miles, 8 available at 50 — see stubWidenFetch below, which
// serves the wider list once the radius chip is changed to 50 miles.
const FIVE_ROWS: SearchResponse = {
  rows: [8, 12, 15, 20, 24].map((miles) => makeRow({ miles })),
  totalInRadius: 5,
  weather: 'ok',
  sunset: UNKNOWN_SUNSET,
};

const EIGHT_ROWS = [8, 12, 15, 20, 24, 30, 38, 45].map((miles) => makeRow({ miles }));

/** Serves FIVE_ROWS by default and EIGHT_ROWS once the request asks for a
 * 50-mile radius — standing in for the real /api/search route, which the
 * widen test expects ResultsView to call rather than navigate away. */
function stubWidenFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL) => {
      const url = new URL(String(input), 'http://localhost');
      const wide = url.searchParams.get('radiusMiles') === '50';
      const rows = wide ? EIGHT_ROWS : FIVE_ROWS.rows;
      const body: SearchResponse = {
        rows,
        totalInRadius: rows.length,
        weather: 'ok',
        sunset: UNKNOWN_SUNSET,
      };
      return { ok: true, json: async () => body } as Response;
    }),
  );
}

describe('results screen', () => {
  test('an empty radius explains itself instead of showing a blank list', async () => {
    renderResults({ rows: [], totalInRadius: 0, weather: 'ok' });
    expect(await screen.findByText(/widen the distance/i)).toBeInTheDocument();
  });

  test('widening the radius chip adds courses without a navigation', async () => {
    stubWidenFetch();
    renderResults(FIVE_ROWS);
    expect(screen.getAllByRole('article')).toHaveLength(5);
    await userEvent.click(screen.getByRole('button', { name: /25 mi/ }));
    await userEvent.click(screen.getByRole('button', { name: /50 mi/ }));
    expect(await screen.findAllByRole('article')).toHaveLength(8);
    expect(screen.getByText(/8 within 50 miles/i)).toBeInTheDocument();
  });

  test('beyond the horizon the card reports weather unknown rather than a window', async () => {
    // A real beyond-horizon search nulls out every row's own forecast
    // and status, since the horizon check is pure date math that
    // applies identically to every course — see search.ts's buildRow.
    const rows = FIVE_ROWS.rows.map((row) => ({ ...row, forecast: null, fit: null, status: 'beyond-horizon' as const }));
    renderResults({ ...FIVE_ROWS, rows, weather: 'beyond-horizon' });
    // Those rows are weather nobody has, so they sit in their own group.
    await userEvent.click(screen.getByRole('button', { name: /not known yet/i }));
    expect(screen.getAllByText(/not yet known/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/^Fits /)).toBeNull();
  });

  // Regression (B2): a course whose daily high is below the search's
  // own minTempF floor must stay on the list, marked rather than
  // hidden — see the spec's "the cold starts dim and the warm
  // afternoon stays visible".
  test('a course colder than asked for stays on the list, marked rather than hidden', () => {
    const cold = makeRow({ forecast: { date: '2027-04-13', highF: 48, hours: FIVE_ROWS.rows[0].forecast!.hours } });
    renderResults({ rows: [cold], totalInRadius: 1, weather: 'ok' });
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByText(/under 55°/)).toBeInTheDocument();
  });

  // Regression (B5): a single course's own forecast fetch can fail
  // even when the rest of the search succeeds (overall weather 'ok').
  // The card must read that row's own status, not the aggregate, or it
  // mislabels a real provider failure as "not yet known" (the wording
  // reserved for a horizon limit).
  test('a row whose own forecast failed reports weather unavailable even when the overall search is ok', async () => {
    const [first, ...rest] = FIVE_ROWS.rows;
    const rows = [{ ...first, forecast: null, fit: null, status: 'unavailable' as const }, ...rest];
    renderResults({ ...FIVE_ROWS, rows, weather: 'ok' });
    await userEvent.click(screen.getByRole('button', { name: /not known yet/i }));
    expect(screen.getAllByText(/weather unavailable/i).length).toBeGreaterThan(0);
    expect(screen.queryAllByText(/not yet known/i)).toHaveLength(0);
  });

  test('a failed refetch surfaces an error and keeps the old results visible', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    renderResults(FIVE_ROWS);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /25 mi/ }));
    await user.click(screen.getByRole('button', { name: /50 mi/ }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    // The failed request never replaced the list already on screen.
    expect(screen.getAllByRole('article')).toHaveLength(5);
  });

  test('a later chip change wins even when its response is not the last to resolve', async () => {
    // Two requests are in flight at once: 50mi (now stale) fires first,
    // then 75mi (the current selection) supersedes it before 50mi's
    // response arrives. Below, the WINNING (75mi) request is resolved
    // first and the STALE (50mi) one resolves after it — the order that
    // actually exercises the guard. In an unguarded implementation, each
    // request runs the same two-await chain (fetch, then .json()), so
    // whichever request's fetch settles first also reaches `setData`
    // first, and whichever settles *second* reaches `setData` *last* and
    // wins by simply overwriting the other. Resolving 75mi first and
    // 50mi second means the stale request's setData would be the one
    // that runs last in an unguarded implementation — exactly the
    // real-world case of a straggling response clobbering a newer,
    // already-correct result. (The reverse order — resolving the stale
    // request first — would make the winning request's setData run last
    // regardless of whether any guard exists, so it passes even with no
    // guard at all and proves nothing; see the fix-round report.)
    const pending: Record<string, () => void> = {};
    const rowsFor = (radius: string) => (radius === '75' ? EIGHT_ROWS : FIVE_ROWS.rows);
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL) => {
        const url = new URL(String(input), 'http://localhost');
        const radius = url.searchParams.get('radiusMiles') ?? '';
        return new Promise<Response>((resolve) => {
          pending[radius] = () => {
            const rows = rowsFor(radius);
            const body: SearchResponse = {
              rows,
              totalInRadius: rows.length,
              weather: 'ok',
              sunset: UNKNOWN_SUNSET,
            };
            resolve({ ok: true, json: async () => body } as Response);
          };
        });
      }),
    );

    renderResults(FIVE_ROWS);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /25 mi/ }));
    await user.click(screen.getByRole('button', { name: /50 mi/ })); // request #1
    await user.click(screen.getByRole('button', { name: /75 mi/ })); // request #2, supersedes #1

    // Resolve the winning (75mi) request first, then the superseded
    // (50mi) one — see the header comment above for why this order, and
    // not the reverse, is the one that actually exercises the guard.
    // Using `waitFor` here rather than `findAllByRole` matters
    // separately: 5 articles are already on screen from the initial
    // render, so a query that merely waits for *some* match would
    // resolve immediately against the stale DOM, before either promise
    // above even gets a microtask tick to flush into state — it would
    // never actually observe the update.
    pending['75']();
    pending['50']();

    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(8);
    });
    expect(screen.queryByText(/5 within 50 miles/i)).toBeNull();
  });

  // The course page records a round's group size and holes and has no
  // other way to learn them: if this link stops carrying them, the
  // golfer's answers from the wizard's "who" step are silently replaced
  // by defaults two screens later.
  test("a course link carries the group size and holes the golfer asked for", () => {
    renderResults(FIVE_ROWS);
    // Scoped to a card: the topbar's home link is the first link on the
    // page and carries no search preferences at all.
    const card = screen.getAllByRole('article')[0];
    const href = within(card).getByRole('link').getAttribute('href')!;
    const params = new URL(href, 'http://localhost').searchParams;
    expect(params.get('players')).toBe('2');
    expect(params.get('holes')).toBe('9');
  });

  test('a home button leads back to your rounds', () => {
    renderResults(FIVE_ROWS);
    expect(screen.getByRole('link', { name: /home/i })).toHaveAttribute('href', '/');
  });

  // The card is styled as a control — cursor: pointer, a hover border —
  // but only the name was ever clickable, so the rest of the box looked
  // interactive and did nothing.
  test('the whole course card is the click target, not just the name', () => {
    renderResults(FIVE_ROWS);
    const card = screen.getAllByRole('article')[0];
    expect(card.className).toMatch(/\bclickable\b/);
    // Exactly one link per card: the stretched name. A second link would
    // mean two tab stops for one destination.
    expect(within(card).getAllByRole('link')).toHaveLength(1);
  });

  test('the course data licence is credited', () => {
    // ODbL-1.0 permits this use and requires attribution. A licence term
    // that only holds when someone remembers is not a licence term.
    renderResults(FIVE_ROWS);
    expect(screen.getByText(/OpenStreetMap contributors/i)).toBeInTheDocument();
  });

  describe('filters that filter', () => {
    /** Nine courses: 4 warm, 3 cold, 2 whose forecast never arrived. */
    const hoursAt = (tempF: number): HourlyConditions[] =>
      Array.from({ length: 10 }, (_, i) => ({
        hour: i + 7, tempF, precipProbability: 5,
        cloudLow: 10, cloudMid: 10, cloudHigh: 10, windMph: 6,
      }));

    function mixed(): SearchResponse {
      const at = (tempF: number, miles: number) =>
        makeRow({ miles, playableHours: hoursAt(tempF) });
      const unknown = (miles: number) =>
        makeRow({ miles, forecast: null, playableHours: [], status: 'beyond-horizon' as const });
      return {
        // 60° clears the default 55° floor and fails a 65° one; the
        // distances straddle 10 miles so narrowing has something to do.
        rows: [
          at(60, 4), at(60, 8), at(60, 12), at(60, 20),
          at(42, 9), at(42, 11), at(42, 12),
          unknown(13), unknown(14),
        ],
        totalInRadius: 9,
        weather: 'ok',
        sunset: UNKNOWN_SUNSET,
      };
    }

    test('only the courses that fit are listed', () => {
      renderResults(mixed());
      // The temperature chip defaults to 55°, so the three 42° courses
      // and the two unknowns are not in the list.
      expect(screen.getAllByRole('article')).toHaveLength(4);
    });

    test('the count line reconciles with what is on screen', () => {
      renderResults(mixed());
      expect(screen.getByText(/9 within 25 miles/)).toBeInTheDocument();
      expect(screen.getByText(/4 fit/)).toBeInTheDocument();
    });

    test('tightening a filter does not go back to the server', async () => {
      const spy = vi.fn();
      vi.stubGlobal('fetch', spy);
      renderResults(mixed());
      await userEvent.click(screen.getByRole('button', { name: /sunny and dry/i }));
      expect(spy).not.toHaveBeenCalled();
    });

    test('loosening the temperature lengthens the list, instantly', async () => {
      renderResults(mixed());
      expect(screen.getAllByRole('article')).toHaveLength(4);
      await userEvent.click(screen.getByRole('button', { name: /55°\+/ }));
      await userEvent.click(screen.getByRole('button', { name: /^Any$/ }));
      expect(screen.getAllByRole('article')).toHaveLength(7);
    });

    // Review focus 1: reachable in one click.
    test('filtering everything out explains itself rather than going blank', async () => {
      renderResults(mixed());
      await userEvent.click(screen.getByRole('button', { name: /55°\+/ }));
      await userEvent.click(screen.getByRole('button', { name: /^65°$/ }));
      expect(screen.queryAllByRole('article')).toHaveLength(0);
      expect(screen.getByText(/none of the 7 courses/i)).toBeInTheDocument();
    });

    test('and the way back is still on screen', async () => {
      renderResults(mixed());
      await userEvent.click(screen.getByRole('button', { name: /55°\+/ }));
      await userEvent.click(screen.getByRole('button', { name: /^65°$/ }));
      expect(screen.getByRole('button', { name: /65°\+/ })).toBeEnabled();
    });

    test('the courses that did not fit can be opened', async () => {
      renderResults(mixed());
      await userEvent.click(screen.getByRole('button', { name: /didn.t fit/i }));
      expect(screen.getAllByRole('article')).toHaveLength(7);
    });

    // Review focus 2 and 3.
    test('courses with no forecast get their own group, not the reject pile', async () => {
      renderResults(mixed());
      expect(screen.getByText(/not known yet/i)).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: /didn.t fit/i }));
      // The unknown rows are not among the ones the reject group shows.
      expect(screen.getAllByRole('article')).toHaveLength(7);
    });

    test('a day past the horizon lists every course under weather not known yet', async () => {
      const allUnknown = {
        rows: [0, 1, 2].map(() => makeRow({ forecast: null, playableHours: [], status: 'beyond-horizon' as const })),
        totalInRadius: 3,
        weather: 'beyond-horizon' as const,
      };
      renderResults(allUnknown);
      expect(screen.getByText(/not known yet/i)).toBeInTheDocument();
      expect(screen.queryByText(/didn.t fit/i)).toBeNull();
    });

    // Review focus 4.
    test('narrowing the distance is instant; widening asks the server', async () => {
      const spy = vi.fn(async () => ({ ok: true, json: async () => mixed() }));
      vi.stubGlobal('fetch', spy);
      renderResults(mixed());                                   // rendered at 25 miles
      await userEvent.click(screen.getByRole('button', { name: /25 mi/ }));
      await userEvent.click(screen.getByRole('button', { name: /10 mi/ }));
      expect(spy).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole('button', { name: /50 mi/ }));
      expect(spy).toHaveBeenCalledTimes(1);
    });

    test('narrowing the distance actually shortens the list', async () => {
      renderResults(mixed());
      const before = screen.getAllByRole('article').length;
      await userEvent.click(screen.getByRole('button', { name: /25 mi/ }));
      await userEvent.click(screen.getByRole('button', { name: /10 mi/ }));
      expect(screen.getAllByRole('article').length).toBeLessThan(before);
    });
  });

  describe('hiding a course', () => {
    /** Answers both endpoints this screen talks to: the hide route with
     *  an ack, the search route with a real response. A single generic
     *  stub would feed the component a body that is not a SearchResponse
     *  and crash it on the refetch. */
    const okFetch = () => {
      const spy = vi.fn(async (url: string, _init?: RequestInit) => ({
        ok: true,
        json: async () => (String(url).includes('/api/search') ? FIVE_ROWS : { ok: true }),
      }));
      vi.stubGlobal('fetch', spy);
      return spy;
    };

    test('each listed course offers a way to hide it', () => {
      renderResults(FIVE_ROWS);
      expect(screen.getAllByRole('button', { name: /hide/i })).toHaveLength(5);
    });

    test('hiding removes it from the list at once', async () => {
      okFetch();
      renderResults(FIVE_ROWS);
      await userEvent.click(screen.getAllByRole('button', { name: /hide/i })[0]);
      expect(screen.getAllByRole('article')).toHaveLength(4);
    });

    test('hiding tells the server, so it stays hidden next search', async () => {
      const spy = okFetch();
      renderResults(FIVE_ROWS);
      await userEvent.click(screen.getAllByRole('button', { name: /hide/i })[0]);
      expect(spy.mock.calls[0][0]).toContain('/api/courses/hidden');
      expect(JSON.parse(spy.mock.calls[0][1]!.body as string)).toMatchObject({
        hidden: true,
      });
    });

    test('a hidden course is not in the didn\'t-fit group either', async () => {
      // Hiding says "this record is wrong", not "not today".
      okFetch();
      renderResults(FIVE_ROWS);
      const name = within(screen.getAllByRole('article')[0]).getByRole('link').textContent!;
      await userEvent.click(screen.getAllByRole('button', { name: /hide/i })[0]);
      const group = screen.queryByRole('button', { name: /didn.t fit/i });
      if (group) await userEvent.click(group);
      expect(screen.queryByText(name)).toBeNull();
    });

    test('the count of hidden courses is the way back', async () => {
      okFetch();
      renderResults(FIVE_ROWS);
      await userEvent.click(screen.getAllByRole('button', { name: /hide/i })[0]);
      expect(screen.getByText(/1 hidden/i)).toBeInTheDocument();
    });

    test('a failed hide says so and leaves the course listed', async () => {
      // Not optimistic, unlike dismissing an alert: a course that
      // vanishes locally and returns next search is worse than one that
      // never vanished.
      vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500 })));
      renderResults(FIVE_ROWS);
      await userEvent.click(screen.getAllByRole('button', { name: /hide/i })[0]);
      expect(await screen.findByText(/couldn.t hide/i)).toBeInTheDocument();
      expect(screen.getAllByRole('article')).toHaveLength(5);
    });

    test('showing them again un-hides on the server, not just on screen', async () => {
      // Clearing only local state would leave them hidden next search,
      // with nothing on screen admitting it.
      const spy = okFetch();
      renderResults(FIVE_ROWS);
      await userEvent.click(screen.getAllByRole('button', { name: /hide/i })[0]);
      await userEvent.click(screen.getByRole('button', { name: /show them again/i }));
      const sent = spy.mock.calls
        .filter((c) => c[1]?.body)
        .map((c) => JSON.parse(c[1]!.body as string));
      expect(sent).toContainEqual(expect.objectContaining({ hidden: false }));
      expect(screen.getAllByRole('article')).toHaveLength(5);
    });

    test('the count line counts a hidden course out', async () => {
      okFetch();
      renderResults(FIVE_ROWS);
      await userEvent.click(screen.getAllByRole('button', { name: /hide/i })[0]);
      expect(screen.getByText(/4 within 25 miles/)).toBeInTheDocument();
    });
  });

  test('a course card makes no claim about tee times', () => {
    // Availability by implication is the thing the rescope removes.
    renderResults(FIVE_ROWS);
    const card = screen.getAllByRole('article')[0];
    expect(within(card).queryByText(/tee sheet|tee times/i)).toBeNull();
  });

  test('a card still shows the figures the golfer judges on', () => {
    renderResults(FIVE_ROWS);
    const card = screen.getAllByRole('article')[0];
    expect(within(card).getByText(/\d+°/)).toBeInTheDocument();
    expect(within(card).getByText(/fits/i)).toBeInTheDocument();
    expect(within(card).getByText(/\d+ mi/)).toBeInTheDocument();
  });

  describe('the radius bookkeeping', () => {
    const fetchSpy = () => {
      const spy = vi.fn(async (_url: string, _init?: RequestInit) => ({
        ok: true,
        json: async () => FIVE_ROWS,
      }));
      vi.stubGlobal('fetch', spy);
      return spy;
    };

    async function openRadius() {
      await userEvent.click(screen.getByRole('button', { name: /25 mi/ }));
    }

    test('sorting after narrowing does not strand the list at the narrow radius', async () => {
      // Sorting refetches. If it refetches at the narrowed radius without
      // recording that, widening back looks like a no-op and the missing
      // courses never return.
      const spy = fetchSpy();
      renderResults(FIVE_ROWS);
      await openRadius();
      await userEvent.click(screen.getByRole('button', { name: /10 mi/ }));
      await userEvent.selectOptions(screen.getByLabelText(/sort/i), 'temperature');
      await openRadius();
      await userEvent.click(screen.getAllByRole('button', { name: /25 mi/ }).at(-1)!);
      const widenCalls = spy.mock.calls.filter((c) => String(c[0]).includes('radiusMiles=25'));
      expect(widenCalls.length).toBeGreaterThan(0);
    });

    test('a failed widen can be retried', async () => {
      // Advancing the recorded radius before the request succeeds makes
      // the retry the error banner asks for impossible.
      const spy = vi.fn(async () => ({ ok: false, status: 500 }));
      vi.stubGlobal('fetch', spy);
      renderResults(FIVE_ROWS);
      await openRadius();
      const fifty = () => screen.getAllByRole('button', { name: /50 mi/ }).at(-1)!;
      await userEvent.click(fifty());
      await screen.findByText(/couldn.t update/i);
      await openRadius();
      await userEvent.click(fifty());
      expect(spy.mock.calls.length).toBeGreaterThan(1);
    });

    test('a course outside the narrowed radius leaves the screen entirely', async () => {
      // Not relabelled as a weather non-match: a sunny 68° course reading
      // "Not a match" with nothing naming distance is a lie about why.
      renderResults(FIVE_ROWS);
      const before = screen.getAllByRole('article').length;
      await openRadius();
      await userEvent.click(screen.getByRole('button', { name: /10 mi/ }));
      const group = screen.queryByRole('button', { name: /didn.t fit/i });
      if (group) await userEvent.click(group);
      expect(screen.getAllByRole('article').length).toBeLessThan(before);
    });

    test('the count line counts only what is within the radius asked for', async () => {
      renderResults(FIVE_ROWS);
      await openRadius();
      await userEvent.click(screen.getByRole('button', { name: /10 mi/ }));
      expect(screen.queryByText(/5 within 10 miles/)).toBeNull();
    });
  });

  describe('a day whose weather is not known', () => {
    const unknownRows = () => ({
      rows: [0, 1, 2].map(() =>
        makeRow({ forecast: null, playableHours: [], status: 'beyond-horizon' as const }),
      ),
      totalInRadius: 3,
      weather: 'beyond-horizon' as const,
      sunset: UNKNOWN_SUNSET,
    });

    test('does not tell you to loosen filters that cannot help', () => {
      // The wizard says the forecast does not reach these days. The
      // results screen must not contradict it.
      renderResults(unknownRows());
      expect(screen.queryByText(/loosen the conditions/i)).toBeNull();
    });

    test('says what is actually true instead', () => {
      renderResults(unknownRows());
      expect(screen.getByText(/the forecast doesn.t reach/i)).toBeInTheDocument();
    });
  });

  test('sorting by good hours reorders when the conditions change', async () => {
    // Sorting used to happen on the server, using the hour count it
    // computed under the search's own filters. Chips no longer refetch,
    // so the order froze: a course that gained hours when you loosened
    // the conditions stayed where it was.
    const cloudy = (h: number): HourlyConditions => ({
      hour: h, tempF: 68, precipProbability: 5,
      cloudLow: 95, cloudMid: 95, cloudHigh: 95, windMph: 6,
    });
    const clear = (h: number): HourlyConditions => ({
      hour: h, tempF: 68, precipProbability: 5,
      cloudLow: 5, cloudMid: 5, cloudHigh: 5, windMph: 6,
    });
    // Both courses qualify under both settings, so neither changes
    // group — only their hour counts swap, which is purely a sort
    // question.
    //   mostly-cloudy: 2 clear hours + 9 cloudy  → 11 at 'anything', 2 at 'sunny'
    //   short-but-clear: 4 clear hours           →  4 at either
    const mostlyCloudy = makeRow({
      miles: 2,
      playableHours: [
        ...Array.from({ length: 2 }, (_, i) => clear(i + 7)),
        ...Array.from({ length: 9 }, (_, i) => cloudy(i + 9)),
      ],
    });
    const shortButClear = makeRow({
      miles: 9,
      playableHours: Array.from({ length: 4 }, (_, i) => clear(i + 7)),
    });
    renderResults({
      rows: [mostlyCloudy, shortButClear],   // server order: nearest first
      totalInRadius: 2, weather: 'ok' as const, sunset: UNKNOWN_SUNSET,
    });
    await userEvent.selectOptions(screen.getByLabelText(/sort/i), 'hours');

    // Sunny and dry is the default: 2 hours against 4, so the shorter
    // clear day leads.
    // Compare the course NAMES, not textContent: the fit window on each
    // card changes with the conditions, so a textContent comparison
    // passes on that alone and proves nothing about the order.
    const names = () =>
      screen.getAllByRole('article').map((a) => within(a).getByRole('link').textContent);
    const whenStrict = names();

    await userEvent.click(screen.getByRole('button', { name: /sunny and dry/i }));
    await userEvent.click(screen.getByRole('button', { name: /anything playable/i }));

    // Anything playable: 11 hours against 4, so the order must flip.
    expect(names()).toEqual([...whenStrict].reverse());
  });
});
