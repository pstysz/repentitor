import { configDefaults, defineConfig } from 'vitest/config';

const maxWorkers = 3;

export default defineConfig({
  test: {
    maxWorkers,
    coverage: {
      provider: 'v8',
      include: ['packages/core/src/**', 'packages/pipeline/src/**'],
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
          name: 'pipeline',
          include: ['packages/pipeline/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'repo',
          include: ['test/**/*.test.ts', 'tools/**/*.test.mjs', '.claude/skills/flow/**/*.test.mjs'],
          exclude: [...configDefaults.exclude, 'test/rules/**', '**/*.emulator.test.*'],
          testTimeout: 0,
          hookTimeout: 0,
        },
      },
      {
        extends: './app/vite.config.ts',
        test: {
          name: 'app',
          maxWorkers,
          include: ['app/**/*.test.{ts,tsx}'],
          exclude: [...configDefaults.exclude, '**/*.emulator.test.*'],
        },
      },
      {
        test: {
          name: 'functions',
          include: ['functions/**/*.test.ts'],
          exclude: [...configDefaults.exclude, '**/*.emulator.test.*'],
        },
      },
      {
        test: {
          name: 'tools',
          include: ['tools/**/*.test.ts'],
          exclude: [...configDefaults.exclude, 'tools/**/*.emulator.test.ts'],
        },
      },
      ...(process.env.FIRESTORE_EMULATOR_HOST
        ? [
            {
              test: {
                name: 'emulator',
                include: ['test/rules/**/*.test.ts', 'tools/**/*.emulator.test.ts', 'app/**/*.emulator.test.ts', 'functions/**/*.emulator.test.ts'],
                fileParallelism: false,
              },
            },
          ]
        : []),
    ],
  },
});
