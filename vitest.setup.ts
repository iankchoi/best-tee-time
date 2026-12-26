// Loaded for every test file — `setupFiles` in vitest.config.ts is not
// scoped by environment, so anything here that touches the DOM must
// check the DOM exists first (the default environment is 'node'; UI
// files opt into jsdom with a per-file pragma).
//
// Adds jest-dom's matchers to vitest's `expect`, unmounts React trees
// between tests so one test's DOM can't leak into the next, and fills
// in the one browser API jsdom leaves out that this app calls.
import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

/**
 * jsdom implements no scrolling at all, so `Element.scrollIntoView` is
 * simply absent — a documented jsdom limitation, not a gap in the app.
 * HomeView calls it when the calendar picks a day, and the optional
 * chain there guards a missing *element*, not a missing *method*, so
 * the call threw inside a click handler and surfaced as an unhandled
 * error on a passing suite. Noise like that is what a real error hides
 * behind.
 *
 * A `vi.fn()` rather than a no-op, so a test can assert the page
 * scrolled to the round it highlighted — see app/page.test.tsx.
 *
 * Guarded, because this file is a setup file for every test, including
 * the node-environment ones where there is no `Element` to patch.
 */
if (typeof Element !== 'undefined') {
  Element.prototype.scrollIntoView = vi.fn();
}

afterEach(() => {
  cleanup();
});
