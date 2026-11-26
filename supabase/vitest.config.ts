import { defineProject } from 'vitest/config';

// Against a real PostgreSQL server (NGG_TEST_DATABASE_URL), test files share cluster-wide
// roles, so they run one at a time. With PGlite every file has its own database.
const realServer = Boolean(process.env.NGG_TEST_DATABASE_URL);

export default defineProject({
  test: {
    name: 'db',
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 120_000,
    fileParallelism: !realServer,
  },
});
