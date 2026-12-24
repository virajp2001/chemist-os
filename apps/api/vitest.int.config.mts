import { defineConfig } from 'vitest/config';

// Integration tests against a real PostgreSQL 17 + PostGIS started by Testcontainers (needs Docker).
export default defineConfig({
  test: {
    include: ['test/integration/**/*.int.test.ts'],
    globalSetup: ['test/integration/global-setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 180_000,
    // One database for the whole run; files run one after another to keep fixtures predictable.
    fileParallelism: false
  }
});
