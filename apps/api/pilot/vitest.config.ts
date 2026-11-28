import { defineConfig } from 'vitest/config';

/**
 * Separate from the test suite: the live check talks to a deployed environment, which calls
 * real AI providers. It runs only with explicit approval for that run (pilot/live.check.ts).
 */
export default defineConfig({
  test: {
    name: 'pilot-live-check',
    environment: 'node',
    include: ['pilot/**/*.check.ts'],
    sequence: { concurrent: false },
    fileParallelism: false,
    testTimeout: 8 * 60_000,
  },
});
