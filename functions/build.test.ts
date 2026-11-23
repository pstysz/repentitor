// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Rolldown } from 'vite';
import { build } from 'vite';
import { afterAll, beforeAll, expect, test } from 'vitest';

const functionsRoot = fileURLToPath(new URL('.', import.meta.url));
const { dependencies } = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8')) as {
  dependencies: Record<string, string>;
};

const outDir = mkdtempSync(join(tmpdir(), 'functions-build-'));
let output: Rolldown.RolldownOutput;

const chunks = () => output.output.filter((item) => item.type === 'chunk');
const packageName = (specifier: string): string =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/');

beforeAll(async () => {
  output = (await build({
    configFile: `${functionsRoot}vite.config.ts`,
    logLevel: 'silent',
    build: { outDir, emptyOutDir: true },
  })) as Rolldown.RolldownOutput;
});

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

test('the build emits one chunk', () => {
  expect(chunks()).toHaveLength(1);
  expect(chunks()[0]?.fileName).toBe('index.js');
});

test('every bare import of the bundle is a dependency of functions/package.json', () => {
  const imports = chunks()
    .flatMap((chunk) => chunk.imports)
    .filter((specifier) => !specifier.startsWith('node:') && !builtinModules.includes(specifier));
  expect(imports.length).toBeGreaterThan(0);
  for (const specifier of imports) expect(Object.keys(dependencies)).toContain(packageName(specifier));
});

test('the bundle carries no import of @repentitor/core or zod', () => {
  const imports = chunks().flatMap((chunk) => chunk.imports);
  expect(imports.filter((specifier) => /^(@repentitor\/core|zod)(\/|$)/.test(specifier))).toEqual([]);
});
