/**
 * WCAG 2.1 relative luminance and contrast ratio.
 *
 * Exists so the palette's contrast can be asserted in a test rather
 * than eyeballed in a browser. The hour strip puts brand-coloured text
 * on a brand-coloured wash in two themes, which is the kind of pairing
 * that looks fine to the person who chose it and fails for everyone
 * reading it in sunlight.
 *
 * https://www.w3.org/TR/WCAG21/#dfn-relative-luminance
 */

/** One sRGB channel, 0-255, linearised. */
function channelLuminance(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/**
 * The three channels of `#RGB` or `#RRGGBB`.
 *
 * Throws rather than guessing on anything else: a token this cannot
 * read is a token the contrast assertions would silently skip, which
 * is the one failure mode a contrast test must not have.
 */
export function parseHex(hex: string): [number, number, number] {
  const body = hex.trim().replace(/^#/, '');
  const full =
    body.length === 3
      ? body
          .split('')
          .map((c) => c + c)
          .join('')
      : body;

  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    throw new Error(`not a hex colour: ${hex}`);
  }

  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return (
    0.2126 * channelLuminance(r) +
    0.7152 * channelLuminance(g) +
    0.0722 * channelLuminance(b)
  );
}

/**
 * Contrast ratio between two colours, 1:1 (identical) to 21:1 (black on
 * white). Order-independent, as WCAG defines it.
 */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * AA for body text. The hour strip's two text sizes — .72rem at weight
 * 700 and 1rem at weight 800 — are both below WCAG's "large text"
 * threshold (18.66px bold / 24px regular), so both are held to this
 * rather than to the 3:1 large-text allowance.
 */
export const AA_BODY_TEXT = 4.5;

/** AA for the boundaries of a user interface component or a state. */
export const AA_NON_TEXT = 3;
