import { NextResponse } from 'next/server';
import { ensureDb } from '../../../../../lib/db/connect';
import { allRounds, updateAlert } from '../../../../../lib/rounds/store';

type Params = { params: Promise<{ id: string }> };

/**
 * Dismisses a round's alert. The only state a client may set: raising is
 * the watcher's job, and a client that could raise an alert could invent
 * weather.
 *
 * The change itself is deliberately left on the row. Dismissing re-arms
 * the round for a *different* change rather than muting it, and the next
 * page load needs the dismissed change on record to tell the two apart.
 */
export async function POST(request: Request, { params }: Params): Promise<NextResponse> {
  ensureDb();

  const { id: rawId } = await params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: 'Expected a round id.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Expected a JSON body.' }, { status: 400 });
  }

  const state = (body as { state?: unknown })?.state;
  if (state !== 'dismissed') {
    return NextResponse.json(
      { error: 'Only "dismissed" can be set here.' },
      { status: 400 },
    );
  }

  const round = allRounds().find((r) => r.id === id);
  if (!round) {
    return NextResponse.json({ error: 'No such round.' }, { status: 404 });
  }

  updateAlert(id, 'dismissed', round.alertJson);
  return NextResponse.json({ ok: true });
}
