import { defineConfig } from 'vitest/config';

// Unit and HTTP tests: no database. Integration tests use vitest.int.config.mts.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    exclude: ['test/integration/**', 'node_modules/**', 'dist/**']
  }
});
