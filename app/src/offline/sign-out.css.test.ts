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
      lib: { entry: fileURLToPath(new URL('sign-out.css.ts', import.meta.url)), formats: ['es'] },
    },
  })) as Rolldown.RolldownOutput[];
  return result
    .flatMap((bundle) => bundle.output)
    .flatMap((item) => (item.type === 'asset' && item.fileName.endsWith('.css') ? [String(item.source)] : []))
    .join('\n');
}

test('a dialog taller than the viewport scrolls', async () => {
  const css = await builtCss();
  const dialog = [...css.matchAll(/\.sign-out_dialog__\w+\s*\{([^}]*)\}/g)].map((match) => match[1] ?? '').join('');
  expect(dialog).toMatch(/max-height:\s*100%/);
  expect(dialog).toMatch(/overflow-y:\s*auto/);
});
