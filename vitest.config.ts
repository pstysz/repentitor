import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { configDefaults, defineConfig } from 'vitest/config';

const maxWorkers = 3;
const runTemp = mkdtempSync(join(tmpdir(), 'vitest-run-'));
process.env.TMPDIR = runTemp;
process.once('exit', () => rmSync(runTemp, { recursive: true, force: true }));
const userConfigHome = mkdtempSync(join(runTemp, 'flow-user-config-'));
const userStateHome = mkdtempSync(join(runTemp, 'flow-user-state-'));
const userHomes = { XDG_CONFIG_HOME: userConfigHome, XDG_STATE_HOME: userStateHome };
const noLimits = { testTimeout: 0, hookTimeout: 0 };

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
          ...noLimits,
        },
      },
      {
        test: {
          name: 'pipeline',
          include: ['packages/pipeline/**/*.test.ts'],
          ...noLimits,
        },
      },
      {
        test: {
          name: 'repo',
          include: ['test/**/*.test.ts', 'tools/**/*.test.mjs', '.claude/skills/flow/**/*.test.mjs'],
          exclude: [...configDefaults.exclude, 'test/rules/**', '**/*.emulator.test.*'],
          ...noLimits,
          env: userHomes,
        },
      },
      {
        extends: './app/vite.config.ts',
        test: {
          name: 'app',
          maxWorkers,
          include: ['app/**/*.test.{ts,tsx}'],
          ...noLimits,
          exclude: [...configDefaults.exclude, '**/*.emulator.test.*'],
        },
      },
      {
        test: {
          name: 'functions',
          include: ['functions/**/*.test.ts'],
          ...noLimits,
          exclude: [...configDefaults.exclude, '**/*.emulator.test.*'],
        },
      },
      {
        test: {
          name: 'tools',
          include: ['tools/**/*.test.ts'],
          ...noLimits,
          exclude: [...configDefaults.exclude, 'tools/**/*.emulator.test.ts'],
          env: userHomes,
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
