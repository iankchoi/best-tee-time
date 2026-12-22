import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { getPlaceInfo } from './client';

// The client treats an absent API key the same as a null place id (no
// network call). The fetch-stubbing tests below are about response
// shapes, not key presence, so a fake key is always in place for them.
beforeEach(() => {
  vi.stubEnv('GOOGLE_PLACES_API_KEY', 'test-key');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('getPlaceInfo', () => {
  test('a course with no place id returns empty fields and still carries attribution', async () => {
    const info = await getPlaceInfo(null);
    expect(info).toMatchObject({ photoUrl: null, rating: null, ratingCount: null });
    expect(info.attribution).toMatch(/Google/);
  });

  test('a place with no photo returns a null photoUrl rather than a broken link', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true, json: async () => ({ rating: 4.3, userRatingCount: 812 })   // no photos key
    }));
    const info = await getPlaceInfo('abc');
    expect(info.photoUrl).toBeNull();
    expect(info.rating).toBe(4.3);
  });

  test('a place with no ratings yet returns nulls, not zero', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));
    const info = await getPlaceInfo('abc');
    expect(info.rating).toBeNull();
    expect(info.ratingCount).toBeNull();
  });

  test('a provider failure degrades to empty fields rather than throwing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await expect(getPlaceInfo('abc')).resolves.toMatchObject({ photoUrl: null, rating: null });
  });

  test('a response body that is the bare JSON value null degrades to empty fields rather than throwing', async () => {
    // Valid JSON, but `.json()` resolves to `null` rather than an
    // object - field access on it must not throw.
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => null }));
    await expect(getPlaceInfo('abc')).resolves.toMatchObject({
      photoUrl: null,
      rating: null,
      ratingCount: null,
    });
  });

  test('a photo URL points at the local proxy route rather than exposing the API key', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ photos: [{ name: 'places/abc123/photos/xyz789' }] }),
    }));
    const info = await getPlaceInfo('abc');
    expect(info.photoUrl).toBe('/api/place-photo?name=places%2Fabc123%2Fphotos%2Fxyz789');
    expect(info.photoUrl).not.toMatch(/key=/);
  });
});
