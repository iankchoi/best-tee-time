import { beforeEach, describe, expect, test, vi } from 'vitest';
import { openDb } from '../../../../lib/db/schema';
import { hiddenCourseIds, setDb } from '../../../../lib/courses/hidden';
import { POST } from './route';

vi.mock('../../../../lib/db/connect', () => ({ ensureDb: vi.fn() }));

function post(body: unknown) {
  return POST(
    new Request('http://localhost/api/courses/hidden', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  setDb(openDb(':memory:'));
});

describe('POST /api/courses/hidden', () => {
  test('hiding a course sticks', async () => {
    const res = await post({ courseId: 'george-wright-golf-course', hidden: true });
    expect(res.status).toBe(200);
    expect(hiddenCourseIds().has('george-wright-golf-course')).toBe(true);
  });

  test('un-hiding brings it back', async () => {
    await post({ courseId: 'george-wright-golf-course', hidden: true });
    await post({ courseId: 'george-wright-golf-course', hidden: false });
    expect(hiddenCourseIds().has('george-wright-golf-course')).toBe(false);
  });

  test('a course this app has never heard of is rejected', async () => {
    expect((await post({ courseId: 'not-a-course', hidden: true })).status).toBe(400);
  });

  test('an id that used to exist is accepted, since a round may point at it', async () => {
    // courseById resolves retired ids through the alias map.
    expect((await post({ courseId: 'the-captains-golf-course', hidden: true })).status).toBe(200);
  });

  test('a missing hidden flag is rejected rather than guessed', async () => {
    expect((await post({ courseId: 'george-wright-golf-course' })).status).toBe(400);
  });

  test('a body that is not JSON is rejected rather than throwing', async () => {
    const res = await POST(
      new Request('http://localhost/api/courses/hidden', { method: 'POST', body: 'not json' }),
    );
    expect(res.status).toBe(400);
  });

  test('nothing is written when validation fails', async () => {
    await post({ courseId: 'not-a-course', hidden: true });
    expect(hiddenCourseIds().size).toBe(0);
  });
});
