import { beforeEach, describe, expect, test, vi } from 'vitest';
import { openDb } from '../../../../../lib/db/schema';
import { allRounds, createRound, setDb, updateAlert } from '../../../../../lib/rounds/store';
import { POST } from './route';

vi.mock('../../../../../lib/db/connect', () => ({ ensureDb: vi.fn() }));

const RAIN = { kind: 'rain-appeared', note: 'Rain now 70% during your round.' };

function seed() {
  const round = createRound({
    courseId: 'george-wright-golf-course',
    date: '2027-04-17',
    teeTime: '14:20',
    players: 4,
    holes: 18,
    bookedAt: new Date().toISOString(),
    baselineJson: '{}',
  });
  updateAlert(round.id, 'raised', JSON.stringify(RAIN));
  return round;
}

function post(id: number | string, body: unknown) {
  return POST(
    new Request(`http://localhost/api/rounds/${id}/alert`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: String(id) }) },
  );
}

beforeEach(() => {
  setDb(openDb(':memory:'));
});

describe('POST /api/rounds/[id]/alert', () => {
  test('dismissing records the state without losing the change', async () => {
    const round = seed();
    const res = await post(round.id, { state: 'dismissed' });
    expect(res.status).toBe(200);

    const stored = allRounds()[0];
    expect(stored.alertState).toBe('dismissed');
    // The dismissed change has to stay on record: it is what the next
    // page load compares against to decide whether to speak again.
    expect(JSON.parse(stored.alertJson!).kind).toBe('rain-appeared');
  });

  test('a state this app does not have is rejected', async () => {
    const round = seed();
    expect((await post(round.id, { state: 'snoozed' })).status).toBe(400);
    expect(allRounds()[0].alertState).toBe('raised');
  });

  test('raising by hand is not something a client may ask for', async () => {
    // Only the watcher raises. A client that could would be able to
    // invent weather.
    const round = seed();
    expect((await post(round.id, { state: 'raised' })).status).toBe(400);
  });

  test('a round that does not exist reports not found', async () => {
    expect((await post(9999, { state: 'dismissed' })).status).toBe(404);
  });

  test('a malformed id is rejected', async () => {
    expect((await post('abc', { state: 'dismissed' })).status).toBe(400);
  });
});
