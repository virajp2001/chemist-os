import { defineConfig } from 'vitest/config';

const src = import.meta.dirname + '/src';

export default defineConfig({
  resolve: {
    alias: [
      // `server-only` throws outside a React Server environment; tests run plain Node.
      { find: 'server-only', replacement: import.meta.dirname + '/test/helpers/empty.ts' },
      { find: /^@\//, replacement: src + '/' }
    ]
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    mockReset: true,
    restoreMocks: true,
    unstubGlobals: true,
    env: {
      NODE_ENV: 'test',
      BACKEND_URL: 'http://backend.test'
    },
    coverage: {
      provider: 'v8',
      include: ['src/lib/**/*.ts', 'src/server/**/*.ts'],
      reporter: ['text', 'html']
    }
  }
});
