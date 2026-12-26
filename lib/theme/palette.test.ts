import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { AA_BODY_TEXT, AA_NON_TEXT, contrastRatio, parseHex } from './contrast';

/**
 * Contrast assertions against the palette that actually ships.
 *
 * The tokens are read out of app/globals.css rather than duplicated
 * here. A copy would drift, and a contrast test that passes against a
 * stale copy of the palette is worse than no contrast test at all — it
 * reports a guarantee it is not checking.
 *
 * This was carried as a deferred minor: "hour-strip colour contrast not
 * computed per theme". It is computed here, in both themes.
 */

const CSS = readFileSync(join(process.cwd(), 'app/globals.css'), 'utf8');

/**
 * The custom properties of one theme block, by token name without the
 * leading `--`.
 *
 * `start` is a string that appears immediately before the block's
 * declarations; the block runs to the next `}`. Crude, and deliberately
 * so: a real CSS parser would be a dependency, and this file's job is
 * to read six colours out of two known blocks, not to understand CSS.
 */
function tokensAfter(start: string): Record<string, string> {
  const from = CSS.indexOf(start);
  expect(from, `theme block not found in globals.css: ${start}`).toBeGreaterThan(-1);
  const block = CSS.slice(from + start.length, CSS.indexOf('}', from + start.length));

  const tokens: Record<string, string> = {};
  for (const [, name, value] of block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{3,6})\s*;/g)) {
    tokens[name] = value;
  }
  return tokens;
}

/** The light palette — the bare `:root` block, per the theme contract. */
const LIGHT = tokensAfter(':root {');

/**
 * The dark palette — read from the `[data-theme="dark"]` block, the one
 * an explicit toggle uses. The `prefers-color-scheme` block is asserted
 * to match it below, so testing one tests both.
 */
const DARK = tokensAfter(':root[data-theme="dark"] {');

/** Every colour pair the hour strip can actually render, as the
 *  cascade in app/globals.css produces them. */
const HOUR_STRIP_TEXT = [
  // .hcell — an hour that does not meet what was asked for.
  { what: '.hcell small (the condition and wind)', fg: 'ink-3', bg: 'card' },
  { what: '.hcell b (the temperature)', fg: 'ink', bg: 'card' },
  // .hcell.fits — an hour that meets it. Brand on the card background.
  { what: '.hcell.fits small', fg: 'brand', bg: 'card' },
  { what: '.hcell.fits b', fg: 'brand', bg: 'card' },
  // .hcell.best — the run the search was decided on, filled rather than
  // outlined. A cell can be .best without being .fits.
  { what: '.hcell.best small', fg: 'ink-3', bg: 'brand-wash' },
  { what: '.hcell.best b', fg: 'ink', bg: 'brand-wash' },
  // Both at once: brand text on the brand wash. The tightest pairing in
  // the strip, and the reason this file exists.
  { what: '.hcell.fits.best small', fg: 'brand', bg: 'brand-wash' },
  { what: '.hcell.fits.best b', fg: 'brand', bg: 'brand-wash' },
] as const;

const THEMES = [
  ['light', LIGHT],
  ['dark', DARK],
] as const;

describe('palette', () => {
  test('both theme blocks were found and carry colours', () => {
    expect(Object.keys(LIGHT).length).toBeGreaterThan(5);
    expect(Object.keys(DARK).length).toBeGreaterThan(5);
  });

  // Guards the extraction above: a regex that silently matched nothing
  // would make every contrast assertion below vacuous.
  test('every token the assertions read is a colour that parses', () => {
    const needed = new Set(HOUR_STRIP_TEXT.flatMap((c) => [c.fg, c.bg]));
    for (const [name, tokens] of THEMES) {
      for (const token of needed) {
        expect(tokens[token], `${name}: --${token}`).toBeDefined();
        expect(() => parseHex(tokens[token])).not.toThrow();
      }
    }
  });

  // The theme contract in the artifact guidance: an explicit toggle and
  // the system preference must land on the same palette. Two blocks
  // holding the same values by hand is exactly how they drift.
  test('the toggled dark palette matches the system-preference one', () => {
    const preferred = tokensAfter(':root:not([data-theme="light"]) {');
    for (const [name, value] of Object.entries(preferred)) {
      expect(DARK[name], `--${name} differs between the two dark blocks`).toBe(value);
    }
  });

  describe.each(THEMES)('%s theme', (_name, tokens) => {
    test.each(HOUR_STRIP_TEXT)('$what clears AA for body text', ({ fg, bg }) => {
      expect(contrastRatio(tokens[fg], tokens[bg])).toBeGreaterThanOrEqual(AA_BODY_TEXT);
    });

    // The "fits" state is carried by colour on the border as well as the
    // text, so the border has to be distinguishable too.
    test('the fits border is distinguishable from the card behind it', () => {
      expect(contrastRatio(tokens.brand, tokens.card)).toBeGreaterThanOrEqual(AA_NON_TEXT);
    });

    // The strip takes focus (it scrolls), so its focus ring is a real
    // interactive affordance and is held to the non-text threshold.
    test('the focus ring is visible against the page behind it', () => {
      expect(contrastRatio(tokens.brand, tokens.ground)).toBeGreaterThanOrEqual(AA_NON_TEXT);
    });
  });
});
