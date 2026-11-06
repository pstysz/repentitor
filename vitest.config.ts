import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: { provider: 'v8' },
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
          passWithNoTests: true,
        },
      },
    ],
  },
});
