import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from './route';

beforeEach(() => {
  vi.stubEnv('GOOGLE_PLACES_API_KEY', 'test-key');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function requestFor(query: string): NextRequest {
  return new NextRequest(`http://localhost/api/place-photo${query}`);
}

describe('GET /api/place-photo', () => {
  test('rejects a missing name without calling the network', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const response = await GET(requestFor(''));
    expect(response.status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  test('rejects a name that is not a Places photo resource path, refusing to act as an open proxy', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const response = await GET(requestFor('?name=https://evil.example.com/steal'));
    expect(response.status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  test('rejects a path-traversal-shaped name', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const response = await GET(requestFor('?name=places/../../etc/passwd'));
    expect(response.status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  test('an absent API key reports not found without calling the network', async () => {
    vi.stubEnv('GOOGLE_PLACES_API_KEY', '');
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const response = await GET(requestFor('?name=places/abc123/photos/xyz789'));
    expect(response.status).toBe(404);
    expect(spy).not.toHaveBeenCalled();
  });

  test('streams the image bytes back for a well-formed photo name', async () => {
    const body = new ReadableStream();
    const spy = vi.fn().mockResolvedValue({
      ok: true,
      body,
      headers: new Headers({ 'content-type': 'image/jpeg' }),
    });
    vi.stubGlobal('fetch', spy);
    const response = await GET(requestFor('?name=places/abc123/photos/xyz789'));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    expect(spy).toHaveBeenCalledWith(
      expect.stringContaining('https://places.googleapis.com/v1/places/abc123/photos/xyz789/media'),
      expect.objectContaining({ headers: { 'X-Goog-Api-Key': 'test-key' } }),
    );
  });

  test('a provider failure degrades to a safe error status rather than throwing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const response = await GET(requestFor('?name=places/abc123/photos/xyz789'));
    expect(response.status).toBe(502);
  });

  test('a non-200 upstream response degrades to a safe error status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403 }));
    const response = await GET(requestFor('?name=places/abc123/photos/xyz789'));
    expect(response.status).toBe(502);
  });
});
