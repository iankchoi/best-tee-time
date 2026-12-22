// Loaded only for DOM-environment test files (see vitest.config.ts's
// environmentMatchGlobs). Adds jest-dom's matchers to vitest's `expect`
// and unmounts React trees between tests so one test's DOM can't leak
// into the next.
import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

afterEach(() => {
  cleanup();
});
