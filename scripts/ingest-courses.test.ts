import { describe, expect, test } from 'vitest';
import { isPlayable, pickTee, toCourse, type SourceListing, type SourceTee } from './ingest-courses';

const LISTING: SourceListing = {
  id: 'uuid-1',
  name: 'Braintree Municipal Golf Course',
  city: 'Braintree',
  state: 'MA',
  type: 'Public/Municipal',
  latitude: 42.1961,
  longitude: -71.0105,
  par: 72,
  website: 'http://www.braintreegolf.com/',
};

const BRAINTREE_TEES: SourceTee[] = [
  { tee_key: 'blue-male', tee_name: 'Blue', gender: 'Male', course_rating: 71.44, slope: 125, par: 72, yardage: 6554 },
  { tee_key: 'white-male', tee_name: 'White', gender: 'Male', course_rating: 70, slope: 123, par: 72, yardage: 6212 },
  { tee_key: 'white-female', tee_name: 'White', gender: 'Female', course_rating: 75.8, slope: 126, par: 72, yardage: 6212 },
  { tee_key: 'gold-male', tee_name: 'Gold', gender: 'Male', course_rating: 66.1, slope: 112, par: 72, yardage: 5493 },
];

const BLUE_ONLY: SourceTee[] = [BRAINTREE_TEES[0]];

describe('isPlayable', () => {
  test('anything the public can book is playable', () => {
    for (const t of ['Public', 'Public/Municipal', 'Municipal', 'Semi-Private', 'Resort', 'Public/Resort', 'public', 'semi-private'])
      expect(isPlayable(t)).toBe(true);
  });

  test('private clubs and military courses are not', () => {
    for (const t of ['Private', 'Private/Resort', 'Resort/Private', 'Military', 'Private/Community', 'private', null, ''])
      expect(isPlayable(t)).toBe(false);
  });

  test('a type nobody has seen before is not assumed playable', () => {
    // Guessing yes puts a course the author cannot book into the list.
    expect(isPlayable('Members Only Thing')).toBe(false);
  });
});

describe('pickTee', () => {
  test('the white tees are the ones a round is usually played from', () => {
    expect(pickTee(BRAINTREE_TEES)?.tee_key).toBe('white-male');
  });

  test('with no white set, the longest available is used', () => {
    expect(pickTee(BLUE_ONLY)?.tee_key).toBe('blue-male');
  });

  test('no tees at all is null, not a guess', () => {
    expect(pickTee([])).toBeNull();
  });
});

describe('toCourse', () => {
  test('a listing becomes a course', () => {
    const c = toCourse(LISTING, { holes: 18 }, BRAINTREE_TEES, 'braintree-municipal-golf-course', null)!;
    expect(c).toMatchObject({
      id: 'braintree-municipal-golf-course',
      name: 'Braintree Municipal Golf Course',
      town: 'Braintree',
      holes: 18,
      par: 72,
      access: 'municipal',
      sourceId: 'uuid-1',
      platform: 'none',
    });
  });

  test('course numbers come from the chosen tee', () => {
    const c = toCourse(LISTING, { holes: 18 }, BRAINTREE_TEES, 'x', null)!;
    expect(c).toMatchObject({ slope: 123, rating: 70, yards: 6212 });
  });

  test('a course with no tee data keeps nulls rather than guessing', () => {
    const c = toCourse(LISTING, { holes: 18 }, [], 'x', null)!;
    expect(c).toMatchObject({ slope: null, rating: null, yards: null });
  });

  test('a course with no coordinates is dropped', () => {
    // The whole app is "what is the weather there". Without a point
    // there is nothing to ask about.
    expect(toCourse({ ...LISTING, latitude: null }, { holes: 18 }, BRAINTREE_TEES, 'x', null)).toBeNull();
    expect(toCourse({ ...LISTING, longitude: null }, { holes: 18 }, BRAINTREE_TEES, 'x', null)).toBeNull();
  });

  test('holes come from the detail call, since the listing has none', () => {
    expect(toCourse(LISTING, { holes: 9 }, BRAINTREE_TEES, 'x', null)!.holes).toBe(9);
  });

  test('a course whose detail call failed is kept, defaulted to eighteen', () => {
    // Dropping a real course over one failed request is worse than
    // assuming the commonest hole count.
    expect(toCourse(LISTING, null, BRAINTREE_TEES, 'x', null)!.holes).toBe(18);
  });

  test('a course with no website records that, rather than an empty string', () => {
    expect(toCourse({ ...LISTING, website: null }, { holes: 18 }, [], 'x', null)!.bookingUrl).toBeNull();
    expect(toCourse({ ...LISTING, website: '' }, { holes: 18 }, [], 'x', null)!.bookingUrl).toBeNull();
  });

  test('the malformed phone number is not carried into the record', () => {
    const c = toCourse(LISTING, { holes: 18 }, BRAINTREE_TEES, 'x', null)!;
    expect(Object.keys(c)).not.toContain('phone');
  });

  test('a place id found earlier is kept', () => {
    expect(toCourse(LISTING, { holes: 18 }, [], 'x', 'ChIJabc')!.placeId).toBe('ChIJabc');
  });

  test('an implausible slope is dropped rather than stored', () => {
    // Community data. A slope of 300 is not a slope.
    const c = toCourse(LISTING, { holes: 18 }, [{ ...BRAINTREE_TEES[1], slope: 300 }], 'x', null)!;
    expect(c.slope).toBeNull();
  });

  test('an implausible yardage is dropped rather than stored', () => {
    const c = toCourse(LISTING, { holes: 18 }, [{ ...BRAINTREE_TEES[1], yardage: 90000 }], 'x', null)!;
    expect(c.yards).toBeNull();
  });
});

describe('data the source gets wrong', () => {
  test('a course outside Massachusetts is dropped', () => {
    // The source lists a "Sudbury" course at 46.42N, -80.88W — that is
    // Sudbury, Ontario. A state listing is not a guarantee of a state.
    expect(toCourse({ ...LISTING, latitude: 46.4198, longitude: -80.8844 }, { holes: 18 }, [], 'x', null)).toBeNull();
  });

  test('a course just inside the state line is kept', () => {
    expect(toCourse({ ...LISTING, latitude: 41.3, longitude: -70.5 }, { holes: 18 }, [], 'x', null)).not.toBeNull();
  });

  test('par overrules a hole count it contradicts', () => {
    // Fresh Pond is a nine. The source says 18 — a real value, so a
    // plausibility check alone passes it — but its par of 35 is one no
    // eighteen-hole course has. Holes drives holes-before-dark, so a
    // believed 18 puts a wrong number in front of the golfer.
    expect(toCourse({ ...LISTING, par: 35 }, { holes: 18 }, [], 'x', null)!.holes).toBe(9);
  });

  test('a full-length course is still eighteen', () => {
    expect(toCourse({ ...LISTING, par: 72 }, { holes: 18 }, [], 'x', null)!.holes).toBe(18);
    expect(toCourse({ ...LISTING, par: 70 }, { holes: 18 }, [], 'x', null)!.holes).toBe(18);
  });

  test('a hole count no golf course has is not believed', () => {
    // The detail endpoint returns 17 and 19 for real courses. Par says
    // what they actually are.
    expect(toCourse({ ...LISTING, par: 27 }, { holes: 19 }, [], 'x', null)!.holes).toBe(9);
    expect(toCourse({ ...LISTING, par: 72 }, { holes: 17 }, [], 'x', null)!.holes).toBe(18);
  });

  test('the hole counts that do exist are kept', () => {
    for (const holes of [9, 18, 27, 36])
      expect(toCourse(LISTING, { holes }, [], 'x', null)!.holes).toBe(holes);
  });

  test('a short par-3 course keeps its real yardage', () => {
    // 1003 yards over a par-27 nine is not a data error; it is Fore Kicks.
    const c = toCourse({ ...LISTING, par: 27 }, { holes: 9 },
      [{ ...BRAINTREE_TEES[1], yardage: 1003, slope: 70, course_rating: 56 }], 'x', null)!;
    expect(c.yards).toBe(1003);
  });
});

describe('hole counts the source gets wrong in the other direction', () => {
  const T = (over: Partial<SourceTee> = {}): SourceTee[] => [
    { tee_key: 'white-male', tee_name: 'White', gender: 'Male', course_rating: 70, slope: 120, par: 72, yardage: 6200, ...over },
  ];

  test('a short course is a nine however many holes it claims', () => {
    // Millwood Farms reports 18 holes and par 70 — the 18-loop par of a
    // nine — over 3,798 yards. No eighteen-hole course is under 4,000.
    expect(toCourse({ ...LISTING, par: 70 }, { holes: 18 }, T({ yardage: 3798 }), 'x', null)!.holes).toBe(9);
  });

  test('a full-length course is unaffected by the yardage check', () => {
    expect(toCourse({ ...LISTING, par: 72 }, { holes: 18 }, T({ yardage: 6200 }), 'x', null)!.holes).toBe(18);
  });

  test('a course reporting zero holes is dropped, not defaulted to eighteen', () => {
    // Sammy K's Golf reports 0 holes, no website and no yardage. It is a
    // driving range, and shipping it as an 18-hole course is worse than
    // missing it.
    expect(toCourse({ ...LISTING, par: null }, { holes: 0 }, [], 'x', null)).toBeNull();
  });

  test('a course with no hole count at all is still kept', () => {
    // An absent count is a failed request, not a claim of zero.
    expect(toCourse(LISTING, null, T(), 'x', null)).not.toBeNull();
  });
});

