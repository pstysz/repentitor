import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      include: ['packages/core/src/**'],
      thresholds: { statements: 99, branches: 97, functions: 100, lines: 100 },
    },
    projects: [
      {
        test: {
          name: 'core',
          include: ['packages/core/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'repo',
          include: ['test/**/*.test.ts', 'tools/**/*.test.mjs'],
        },
      },
    ],
  },
});
