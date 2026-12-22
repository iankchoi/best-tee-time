import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    env: {
      // Every daylight and forecast assertion in this plan is written in
      // local Massachusetts time. Pin the test timezone so those
      // assertions behave the same on a laptop and in CI, regardless of
      // the host's local timezone.
      TZ: 'America/New_York',
    },
  },
});
