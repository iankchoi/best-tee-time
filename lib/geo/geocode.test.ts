import { afterEach, describe, test, expect, vi } from 'vitest';
import { geocodeTown, suggestTowns } from './geocode';

afterEach(() => {
  vi.unstubAllGlobals();
});

// Trimmed from a real Open-Meteo geocoding response for "Concord" —
// same shape used by lib/weather/open-meteo.test.ts for its sibling
// client. The Massachusetts Concord sits third, after bigger same-
// named towns in other states, which is exactly the case this module
// exists to get right.
const CONCORD_RESULTS = {
  results: [
    { name: 'Concord', latitude: 37.97798, longitude: -122.03107, admin1: 'California', country_code: 'US' },
    { name: 'Concord', latitude: 35.40888, longitude: -80.58158, admin1: 'North Carolina', country_code: 'US' },
    { name: 'Concord', latitude: 42.46037, longitude: -71.34895, admin1: 'Massachusetts', country_code: 'US' },
    { name: 'Concord', latitude: 43.20814, longitude: -71.53757, admin1: 'New Hampshire', country_code: 'US' },
  ],
};

// "Springfield" without a Massachusetts hit in the result window —
// e.g. a search cut off before the MA entry, or a town whose name
// genuinely doesn't exist in Massachusetts.
const SPRINGFIELD_NO_MA_RESULTS = {
  results: [
    { name: 'Springfield', latitude: 37.21533, longitude: -93.29824, admin1: 'Missouri', country_code: 'US' },
    { name: 'Springfield', latitude: 39.79812, longitude: -89.64409, admin1: 'Illinois', country_code: 'US' },
  ],
};

describe('geocodeTown', () => {
  test('a resolvable town returns its Massachusetts coordinates, not a same-named town elsewhere', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => CONCORD_RESULTS }));
    const r = await geocodeTown('Concord');
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.match.lat).toBeCloseTo(42.46037);
    expect(r.match.lon).toBeCloseTo(-71.34895);
    expect(r.match.label).toBe('Concord, MA');
  });

  test('a town with no Massachusetts match reports no-match rather than guessing another state', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => SPRINGFIELD_NO_MA_RESULTS }));
    const r = await geocodeTown('Springfield');
    expect(r.status).toBe('no-match');
  });

  test('a town nobody has heard of reports no-match', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ generationtime_ms: 0.1 }) }));
    const r = await geocodeTown('zzzznotarealplacexyz');
    expect(r.status).toBe('no-match');
  });

  test('a provider rejection reports unavailable rather than throwing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    const r = await geocodeTown('Concord');
    expect(r.status).toBe('unavailable');
  });

  test('a non-200 response reports unavailable rather than throwing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 429 }));
    const r = await geocodeTown('Concord');
    expect(r.status).toBe('unavailable');
  });
});

describe('suggestTowns', () => {
  test('returns every Massachusetts match, discarding same-named towns elsewhere', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => CONCORD_RESULTS }));
    const result = await suggestTowns('Concord');
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.matches).toEqual([{ lat: 42.46037, lon: -71.34895, label: 'Concord, MA' }]);
  });

  test('de-duplicates towns the provider lists more than once', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          results: [
            { name: 'Newton', latitude: 42.337, longitude: -71.2092, admin1: 'Massachusetts', country_code: 'US' },
            { name: 'Newton', latitude: 42.3371, longitude: -71.2093, admin1: 'Massachusetts', country_code: 'US' },
            { name: 'Needham', latitude: 42.2809, longitude: -71.2328, admin1: 'Massachusetts', country_code: 'US' },
          ],
        }),
      }),
    );
    const result = await suggestTowns('Newt');
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    // Two Newton entries collapse to one; Needham survives alongside it.
    expect(result.matches.map((m) => m.label)).toEqual(['Newton, MA', 'Needham, MA']);
  });

  test('a query under three characters costs no network call', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const result = await suggestTowns('Co');
    expect(result).toEqual({ status: 'ok', matches: [] });
    expect(spy).not.toHaveBeenCalled();
  });

  test('a provider failure reports unavailable rather than throwing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await expect(suggestTowns('Concord')).resolves.toMatchObject({ status: 'unavailable' });
  });

  test('a non-200 reports unavailable rather than throwing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 429 }));
    await expect(suggestTowns('Concord')).resolves.toMatchObject({ status: 'unavailable' });
  });

  test('honours the limit', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => CONCORD_RESULTS }));
    const result = await suggestTowns('Concord', 1);
    if (result.status !== 'ok') return;
    expect(result.matches).toHaveLength(1);
  });
});
