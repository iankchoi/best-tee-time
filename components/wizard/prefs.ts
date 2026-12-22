import type { Quality } from '../../lib/search/quality';

/**
 * Everything the search wizard collects. `date` is a single
 * YYYY-MM-DD day — an earlier draft of this app allowed several days
 * at once, but every downstream screen (results, course, fit-window
 * labels) assumes exactly one, so the wizard never offers more.
 */
export type Prefs = {
  origin: { lat: number; lon: number; label: string };
  radiusMiles: number; // 5-75
  date: string; // YYYY-MM-DD, a single day
  minQuality: Quality;
  minTempF: number;
  players: 1 | 2 | 3 | 4;
  holes: 9 | 18;
};

/**
 * No geocoder exists anywhere in this app (none of the plan's tasks
 * build one) — typing a town name cannot be resolved to coordinates
 * yet. Rather than fake a lookup, a typed town keeps its label but
 * falls back to this fixed point (Boston) for distance math, which is
 * at least a reasonable center for "somewhere in Massachusetts".
 */
export const FALLBACK_ORIGIN = { lat: 42.3601, lon: -71.0589 };

export const DEFAULT_PREFS: Prefs = {
  origin: { ...FALLBACK_ORIGIN, label: '' },
  radiusMiles: 25,
  date: toISODate(new Date()),
  minQuality: 3,
  minTempF: 55,
  players: 4,
  holes: 18,
};

/** Formats a Date as a local YYYY-MM-DD, never through UTC. */
export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Serializes preferences into a query string for `/results`. */
export function prefsToQuery(p: Prefs): string {
  const params = new URLSearchParams({
    lat: String(p.origin.lat),
    lon: String(p.origin.lon),
    label: p.origin.label,
    radiusMiles: String(p.radiusMiles),
    date: p.date,
    minQuality: String(p.minQuality),
    minTempF: String(p.minTempF),
    players: String(p.players),
    holes: String(p.holes),
  });
  return params.toString();
}

const LAST_RUN_KEY = 'tee-time:last-prefs';

/** Reads the previous run's answers for the step-one skip escape. */
export function readLastPrefs(): Prefs | null {
  try {
    const raw = window.localStorage.getItem(LAST_RUN_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as Prefs;
  } catch {
    return null;
  }
}

/** Saves this run's answers so a future visit can skip straight past step one. */
export function saveLastPrefs(prefs: Prefs): void {
  try {
    window.localStorage.setItem(LAST_RUN_KEY, JSON.stringify(prefs));
  } catch {
    // Storage can be unavailable (private browsing, quota); the skip
    // escape simply won't be offered next time, which is harmless.
  }
}
