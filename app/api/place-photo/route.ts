import { NextRequest } from 'next/server';
import { isValidPlacePhotoName } from '../../../lib/places/client';

/**
 * Proxies a Google Places photo through the server so the Places API
 * key never reaches the browser. `lib/places/client.ts` points
 * `photoUrl` at this route instead of Google's media endpoint directly
 * - putting `?key=<apiKey>` on an `<img src>` would ship the key in
 * page source, devtools and browser history.
 *
 * Deliberately minimal: validate the `name` parameter looks like a
 * Places photo resource path (so this can't be used as an open proxy
 * for arbitrary URLs), fetch the image with the key attached
 * server-side, and stream the bytes back. No caching, resizing or
 * retry logic - that's more than this route needs to do.
 */

const PHOTO_MAX_WIDTH_PX = 800;

export async function GET(request: NextRequest): Promise<Response> {
  const name = request.nextUrl.searchParams.get('name');
  if (!name || !isValidPlacePhotoName(name)) {
    return new Response(null, { status: 400 });
  }

  const apiKey = process.env.GOOGLE_PLACES_API_KEY;
  if (!apiKey) {
    return new Response(null, { status: 404 });
  }

  let upstream: Response;
  try {
    upstream = await fetch(
      `https://places.googleapis.com/v1/${name}/media?maxWidthPx=${PHOTO_MAX_WIDTH_PX}`,
      { headers: { 'X-Goog-Api-Key': apiKey } },
    );
  } catch {
    return new Response(null, { status: 502 });
  }

  if (!upstream.ok || !upstream.body) {
    return new Response(null, { status: 502 });
  }

  return new Response(upstream.body, {
    status: 200,
    headers: {
      'Content-Type': upstream.headers.get('content-type') ?? 'image/jpeg',
    },
  });
}
