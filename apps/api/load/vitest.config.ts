import { defineConfig } from 'vitest/config';

/** Load tests are slow and run on demand (`npm run test:load`), not with `npm test`. */
export default defineConfig({
  test: {
    name: 'load',
    environment: 'node',
    include: ['load/**/*.test.ts'],
    root: new URL('..', import.meta.url).pathname,
    testTimeout: 40 * 60_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
