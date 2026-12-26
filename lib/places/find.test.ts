import { afterEach, describe, expect, test, vi } from 'vitest';
import { findPlaceId } from './find';

const BOSTON = { lat: 42.26, lon: -71.13 };
const NEAR = { latitude: 42.265, longitude: -71.135 };
const FLORIDA = { latitude: 27.99, longitude: -82.45 };

function stubPlaces(places: unknown[]) {
  const spy = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ places }) });
  vi.stubGlobal('fetch', spy);
  return spy;
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.GOOGLE_PLACES_API_KEY;
});

function withKey() {
  process.env.GOOGLE_PLACES_API_KEY = 'test-key';
}

describe('findPlaceId', () => {
  test('a confident match returns its place id', async () => {
    withKey();
    stubPlaces([{ id: 'ChIJxyz', displayName: { text: 'George Wright Golf Course' }, location: NEAR }]);
    expect(await findPlaceId('George Wright Golf Course', BOSTON)).toBe('ChIJxyz');
  });

  // Review focus 4: a wrong place id puts a wrong photo on a course page,
  // which is worse than the empty slot there today.
  test('a match far from the course is rejected', async () => {
    withKey();
    stubPlaces([{ id: 'ChIJwrong', displayName: { text: 'George Wright Golf Course' }, location: FLORIDA }]);
    expect(await findPlaceId('George Wright Golf Course', BOSTON)).toBeNull();
  });

  test('a match whose name is unrelated is rejected', async () => {
    withKey();
    stubPlaces([{ id: 'ChIJwrong', displayName: { text: 'Boston Dry Cleaners' }, location: NEAR }]);
    expect(await findPlaceId('George Wright Golf Course', BOSTON)).toBeNull();
  });

  test('a near match on a different course at the same complex is rejected', async () => {
    withKey();
    stubPlaces([{ id: 'ChIJother', displayName: { text: 'Stow Acres South' }, location: NEAR }]);
    expect(await findPlaceId('Juniper Hill Golf Course', BOSTON)).toBeNull();
  });

  test('a match differing only in common words is accepted', async () => {
    withKey();
    stubPlaces([{ id: 'ChIJok', displayName: { text: 'George Wright Golf Club' }, location: NEAR }]);
    expect(await findPlaceId('George Wright Golf Course', BOSTON)).toBe('ChIJok');
  });

  test('no results is null, not an error', async () => {
    withKey();
    stubPlaces([]);
    expect(await findPlaceId('Nowhere Golf Club', BOSTON)).toBeNull();
  });

  test('a response with no places field at all is null', async () => {
    withKey();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));
    expect(await findPlaceId('Nowhere Golf Club', BOSTON)).toBeNull();
  });

  test('a provider failure is null rather than a throw', async () => {
    withKey();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await findPlaceId('George Wright Golf Course', BOSTON)).toBeNull();
  });

  test('a non-200 is null rather than a throw', async () => {
    withKey();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403 }));
    expect(await findPlaceId('George Wright Golf Course', BOSTON)).toBeNull();
  });

  test('no api key means no request and no place id', async () => {
    const spy = stubPlaces([{ id: 'ChIJxyz', displayName: { text: 'x' }, location: NEAR }]);
    expect(await findPlaceId('George Wright Golf Course', BOSTON)).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  test('the key never reaches the query string', async () => {
    withKey();
    const spy = stubPlaces([]);
    await findPlaceId('George Wright Golf Course', BOSTON);
    const [url, init] = spy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).not.toContain('test-key');
    expect((init.headers as Record<string, string>)['X-Goog-Api-Key']).toBe('test-key');
  });
});
