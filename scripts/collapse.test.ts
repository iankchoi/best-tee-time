import { describe, expect, test } from 'vitest';
import type { Course } from '../lib/courses/types';
import { collapseFacilities, mergeAliases } from './ingest-courses';

function course(over: Partial<Course>): Course {
  return {
    id: 'x', name: 'X Golf Club', town: 'Boston', lat: 42.2, lon: -71.1,
    holes: 18, par: 72, yards: 6200, slope: 120, rating: 70,
    placeId: null, bookingUrl: 'https://x.com/', access: 'public',
    sourceId: 'uuid-x', platform: 'none',
    ...over,
  };
}

describe('collapseFacilities', () => {
  test('the same course listed twice becomes one', () => {
    const { courses } = collapseFacilities([
      course({ id: 'pinehills-golf-club', name: 'Pinehills Golf Club' }),
      course({ id: 'pinehills-golf-club-jones-course', name: 'Pinehills Golf Club Jones Course' }),
    ]);
    expect(courses).toHaveLength(1);
  });

  test('several courses at one place become one entry for the place', () => {
    // Granite Links lists its club plus three nines at identical
    // coordinates. For a weather app they are one drive and one forecast.
    const { courses } = collapseFacilities([
      course({ id: 'granite-links-golf-club', name: 'Granite Links Golf Club' }),
      course({ id: 'granite', name: 'Granite Links Golf Club At Quarry Hills Granite' }),
      course({ id: 'milton', name: 'Granite Links Golf Club At Quarry Hills Milton' }),
      course({ id: 'quincy', name: 'Granite Links Golf Club At Quarry Hills Quincy' }),
    ]);
    expect(courses).toHaveLength(1);
  });

  test('two different clubs that happen to be neighbours are left alone', () => {
    // Country Club Of Billerica and Tewksbury Country Club sit within
    // 300m of each other. Distance alone would wrongly fuse them.
    const { courses } = collapseFacilities([
      course({ id: 'country-club-of-billerica', name: 'Country Club Of Billerica' }),
      course({ id: 'tewksbury-country-club', name: 'Tewksbury Country Club', lat: 42.2015 }),
    ]);
    expect(courses).toHaveLength(2);
  });

  test('two courses sharing a name but miles apart are left alone', () => {
    const { courses } = collapseFacilities([
      course({ id: 'oak-ridge-a', name: 'Oak Ridge Golf Club' }),
      course({ id: 'oak-ridge-b', name: 'Oak Ridge Golf Club', lat: 42.8, lon: -72.5 }),
    ]);
    expect(courses).toHaveLength(2);
  });

  test('courses sharing only a website are left alone', () => {
    // Bass River and Bayberry Hills are different courses in different
    // places; Yarmouth books both through one site.
    const { courses } = collapseFacilities([
      course({ id: 'bass-river', name: 'Bass River Golf Course', bookingUrl: 'https://golfyarmouth.com/' }),
      course({ id: 'bayberry', name: 'Bayberry Hills Golf Course', lat: 41.68, lon: -70.22, bookingUrl: 'https://golfyarmouth.com/' }),
    ]);
    expect(courses).toHaveLength(2);
  });

  test('the survivor is the record with the fullest numbers', () => {
    const { courses } = collapseFacilities([
      course({ id: 'sparse', name: 'Pinehills Golf Club Jones Course', slope: null, rating: null }),
      course({ id: 'full', name: 'Pinehills Golf Club', slope: 127, rating: 69.8 }),
    ]);
    expect(courses[0].id).toBe('full');
  });

  test('between equally complete records the plainer name wins', () => {
    const { courses } = collapseFacilities([
      course({ id: 'long', name: 'Crosswinds Golf Club Ouimet Zaharias' }),
      course({ id: 'short', name: 'Crosswinds Golf Club' }),
    ]);
    expect(courses[0].id).toBe('short');
  });

  // The reason this is safe at all.
  test('every id that disappears becomes an alias to the one that survived', () => {
    const { aliases } = collapseFacilities([
      course({ id: 'pinehills-golf-club', name: 'Pinehills Golf Club' }),
      course({ id: 'pinehills-jones', name: 'Pinehills Golf Club Jones Course', slope: null }),
    ]);
    expect(aliases['pinehills-jones']).toBe('pinehills-golf-club');
  });

  test('a surviving id is never an alias to itself', () => {
    const { courses, aliases } = collapseFacilities([
      course({ id: 'a', name: 'Pinehills Golf Club' }),
      course({ id: 'b', name: 'Pinehills Golf Club Jones Course', slope: null }),
    ]);
    expect(aliases[courses[0].id]).toBeUndefined();
  });

  test('a course with no neighbours is untouched and aliases nothing', () => {
    const only = course({ id: 'alone', name: 'Alone Golf Club' });
    const { courses, aliases } = collapseFacilities([only]);
    expect(courses).toEqual([only]);
    expect(aliases).toEqual({});
  });
});

describe('collapsing twice', () => {
  test('a facility split across a kilometre is still one place', () => {
    // Granite Links' two records sit 567m apart: the source pins the
    // clubhouse and one of the nines. Golf courses are large.
    const { courses } = collapseFacilities([
      course({ id: 'granite-links-golf-club', name: 'Granite Links Golf Club', lat: 42.2419439, lon: -71.0550183 }),
      course({ id: 'milton-nine', name: 'Granite Links Golf Club At Quarry Hills Milton Nine', lat: 42.2442229, lon: -71.0488488, slope: null }),
    ]);
    expect(courses).toHaveLength(1);
  });

  test('two clubs a kilometre apart with nothing in common stay separate', () => {
    const { courses } = collapseFacilities([
      course({ id: 'delmont', name: 'Delmont Golf Course', lat: 42.2, lon: -71.1 }),
      course({ id: 'hazelton', name: 'Hazelton Golf Club', lat: 42.206, lon: -71.1 }),
    ]);
    expect(courses).toHaveLength(2);
  });

  test('a practice facility never represents the course it sits on', () => {
    // "Juniper Hill - Golf Teaching Center" carries fuller numbers than
    // the course itself, so completeness alone makes the teaching centre
    // the name a golfer sees. It is not what he searched for.
    const { courses } = collapseFacilities([
      course({ id: 'teaching', name: 'Juniper Hill - Golf Teaching Center' }),
      course({ id: 'lakeside', name: 'Lakeside At Juniper Hill Golf Course', lat: 42.2005, rating: null }),
    ]);
    expect(courses[0].id).toBe('lakeside');
  });

  test('a practice facility on its own is still kept', () => {
    // It may be the only record for that place, and the app does not
    // decide what is worth playing.
    const { courses } = collapseFacilities([course({ id: 'academy', name: 'Weathervane Golf Academy' })]);
    expect(courses).toHaveLength(1);
  });
});

describe('mergeAliases', () => {
  test('aliases from an earlier run are kept', () => {
    const merged = mergeAliases({ old: 'survivor' }, {});
    expect(merged.old).toBe('survivor');
  });

  test('an alias whose target was itself collapsed follows it', () => {
    // Without this, a round at `old` points at `survivor`, which no
    // longer exists — the exact silent disappearance this guards.
    const merged = mergeAliases({ old: 'survivor' }, { survivor: 'final' });
    expect(merged.old).toBe('final');
    expect(merged.survivor).toBe('final');
  });

  test('nothing ever aliases to itself', () => {
    const merged = mergeAliases({ a: 'b' }, { b: 'b' });
    expect(merged.b).toBeUndefined();
  });
});
