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

  // Regression (C2): a name with the right shape but an extra or
  // missing segment (a doubled slash producing an empty segment, or a
  // fifth segment tacked on) must still be rejected — segment *count*
  // and the two literal positions are the actual security boundary,
  // not a guess at Google's id character set.
  test('rejects a name with an empty segment from a doubled slash', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const response = await GET(requestFor('?name=places//photos/xyz789'));
    expect(response.status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  test('rejects a name with a fifth, unexpected segment', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const response = await GET(requestFor('?name=places/abc123/photos/xyz789/extra'));
    expect(response.status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  // Regression (C2): a real Places id segment may contain characters
  // the old regex ([A-Za-z0-9_-] only) would have rejected outright —
  // nobody here has confirmed Google's actual alphabet. The route must
  // accept such a name and percent-encode each id segment on its way
  // into the upstream URL, rather than interpolating it raw.
  test('accepts an id segment with characters outside the old regex, percent-encoding it upstream', async () => {
    const spy = vi.fn().mockResolvedValue({
      ok: true,
      body: new ReadableStream(),
      headers: new Headers({ 'content-type': 'image/jpeg' }),
    });
    vi.stubGlobal('fetch', spy);
    const response = await GET(requestFor('?name=places/abc~123/photos/xyz.456'));
    expect(response.status).toBe(200);
    expect(spy).toHaveBeenCalledWith(
      expect.stringContaining('/v1/places/abc~123/photos/xyz.456/media'),
      expect.anything(),
    );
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
