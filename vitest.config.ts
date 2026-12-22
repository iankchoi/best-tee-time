import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Pure-logic tests (every existing .test.ts file) never touch the
    // DOM and keep running in this lightweight default. Only UI tests
    // that render components need a DOM; each such file opts in per
    // file with a `// @vitest-environment jsdom` pragma at its top
    // (see app/page.test.tsx) rather than switching the whole suite to
    // jsdom, which would needlessly change the other 78 tests' environment.
    environment: 'node',
    setupFiles: ['./vitest.setup.ts'],
    env: {
      // Every daylight and forecast assertion in this plan is written in
      // local Massachusetts time. Pin the test timezone so those
      // assertions behave the same on a laptop and in CI, regardless of
      // the host's local timezone.
      TZ: 'America/New_York',
    },
  },
});
