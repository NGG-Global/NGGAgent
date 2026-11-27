import { defineConfig } from 'vitest/config';

/** Separate from the test suite: the benchmark makes real provider calls when approved. */
export default defineConfig({
  test: {
    name: 'ai-benchmark',
    environment: 'node',
    include: ['benchmark/**/*.bench.ts'],
    sequence: { concurrent: false },
    fileParallelism: false,
  },
});
