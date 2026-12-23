import { NextResponse } from 'next/server';
import { ensureDb } from '../../../lib/db/connect';
import { courseById } from '../../../lib/courses/directory';
import { createRound, deleteRound } from '../../../lib/rounds/store';
import type { RoundEvent } from '../../../lib/rounds/types';
import { fetchDayForecast } from '../../../lib/weather/open-meteo';

const PLAYER_COUNTS = [1, 2, 3, 4];
const HOLE_COUNTS = [9, 18];

function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  // Rejects 2027-02-31 and friends: Date normalises them, so a round
  // trip through the constructor is what proves the day exists.
  const at = new Date(year, month - 1, day);
  return (
    at.getFullYear() === year && at.getMonth() === month - 1 && at.getDate() === day
  );
}

/**
 * A tee time as `HH:MM`, zero-padded, or null.
 *
 * The padding is not cosmetic. Both the store's `ORDER BY date, tee_time`
 * and the home screen's calendar flag compare this column as a string,
 * so an unpadded `8:10` would sort after `15:40` and the flag would
 * light up the later round. Accept the loose form and normalise it
 * rather than rejecting it, since `8:10` is a real time a person means.
 */
function asClockTime(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = value.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/**
 * Narrows an untrusted request body to a `RoundEvent`, or null. Every
 * field is checked before anything is written: a round is the one thing
 * in this app with a long life — it is watched until tee-off and shown on
 * the home screen until then — so a nonsense row would keep resurfacing
 * rather than vanishing with the request.
 */
function parseRoundEvent(body: unknown): RoundEvent | null {
  if (typeof body !== 'object' || body === null) return null;
  const { courseId, date, teeTime, players, holes } = body as Record<string, unknown>;

  if (typeof courseId !== 'string' || !courseById(courseId)) return null;
  if (!isCalendarDate(date)) return null;

  const clockTime = asClockTime(teeTime);
  if (clockTime === null) return null;
  if (typeof players !== 'number' || !PLAYER_COUNTS.includes(players)) return null;
  if (typeof holes !== 'number' || !HOLE_COUNTS.includes(holes)) return null;

  return {
    courseId,
    date,
    teeTime: clockTime,
    players: players as RoundEvent['players'],
    holes: holes as RoundEvent['holes'],
  };
}

/**
 * Records a round the golfer has just booked elsewhere, capturing the
 * forecast for its day as the watcher's baseline.
 *
 * A baseline is stored only when the provider actually answered. Beyond
 * the forecast horizon and a provider outage both store null, and mean
 * the same thing downstream: there is nothing to compare against. The
 * round is still recorded in both cases — the booking is real whatever
 * the weather API was doing at that second, and a golfer who had to
 * re-enter it because the network blipped would stop bothering.
 */
export async function POST(request: Request): Promise<NextResponse> {
  ensureDb();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Expected a JSON body.' }, { status: 400 });
  }

  const event = parseRoundEvent(body);
  if (!event) {
    return NextResponse.json({ error: 'Not a round this app can book.' }, { status: 400 });
  }

  const course = courseById(event.courseId)!;
  const result = await fetchDayForecast(course, event.date);
  const baselineJson = result.status === 'ok' ? JSON.stringify(result.forecast) : null;

  const round = createRound({
    ...event,
    bookedAt: new Date().toISOString(),
    baselineJson,
  });

  return NextResponse.json({ round });
}

/** Removes a round. 404 when there was none, so "it's gone" and "it was
 * never there" don't read the same to a caller. */
export async function DELETE(request: Request): Promise<NextResponse> {
  ensureDb();

  const id = Number(new URL(request.url).searchParams.get('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: 'Expected a round id.' }, { status: 400 });
  }

  if (!deleteRound(id)) {
    return NextResponse.json({ error: 'No such round.' }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
