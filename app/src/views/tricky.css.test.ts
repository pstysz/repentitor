// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { vanillaExtractPlugin } from '@vanilla-extract/vite-plugin';
import type { Rolldown } from 'vite';
import { build } from 'vite';
import { expect, test } from 'vitest';

async function builtCss(): Promise<string> {
  const result = (await build({
    configFile: false,
    logLevel: 'silent',
    plugins: [vanillaExtractPlugin({ identifiers: 'debug' })],
    build: {
      write: false,
      cssMinify: false,
      lib: { entry: fileURLToPath(new URL('tricky.css.ts', import.meta.url)), formats: ['es'] },
    },
  })) as Rolldown.RolldownOutput[];
  return result
    .flatMap((bundle) => bundle.output)
    .flatMap((item) => (item.type === 'asset' && item.fileName.endsWith('.css') ? [String(item.source)] : []))
    .join('\n');
}

test('Explain keeps the text button color in every state', async () => {
  const rules = [...(await builtCss()).matchAll(/\.tricky_explain__[^{}]*\{([^}]*)\}/g)].map((match) => match[1] ?? '');
  expect(rules).not.toHaveLength(0);
  expect(rules.join('')).not.toMatch(/(^|;)\s*color:/);
}, 30_000);
