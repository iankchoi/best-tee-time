import coursesData from '../../data/ma-courses.json';
import type { Course } from './types';

/**
 * Turns a name into the readable part of an id: lowercase, accents
 * folded, everything but letters, digits and spaces dropped, spaces
 * collapsed to single hyphens.
 */
function baseSlug(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    // Apostrophes close up rather than separate: "Captain's" is
    // "captains", not "captain-s" — and the existing directory already
    // spells it that way, so a legacy id would otherwise fail to
    // regenerate.
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, '-');
}

/**
 * A readable id that no other course in this run already has.
 *
 * Uniqueness is the whole point. A booked round references its course by
 * id and nothing enforces that reference, so two courses sharing an id
 * does not merely confuse a URL — it makes one course's rounds disappear
 * from the home screen and the watcher, silently.
 *
 * Collisions are resolved by adding the town, then by a number. The town
 * first because `pine-oaks-golf-club-south-easton` tells a reader which
 * course it is and `pine-oaks-golf-club-2` does not.
 */
export function slugFor(name: string, town: string, taken: ReadonlySet<string>): string {
  const base = baseSlug(name) || baseSlug(town) || 'course';
  if (!taken.has(base)) return base;

  const withTown = baseSlug(`${name} ${town}`);
  if (withTown !== base && !taken.has(withTown)) return withTown;

  for (let n = 2; ; n += 1) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/**
 * The ids that already exist, keyed by the OpenGolfAPI record they match.
 * An ingest must reuse these rather than minting new ones: a round booked
 * before the ingest points at the old id forever.
 *
 * Built from the directory itself, so the two can never drift apart. A
 * hand-seeded course with no known source record is absent, which is
 * correct — the ingest has no way to recognise it and will add it as new.
 */
export const LEGACY_IDS: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(
    (coursesData as Course[])
      .filter((c) => c.sourceId !== null)
      .map((c) => [c.sourceId as string, c.id]),
  ),
);
