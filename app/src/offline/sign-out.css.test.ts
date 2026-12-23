// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { vanillaExtractPlugin } from '@vanilla-extract/vite-plugin';
import type { Rolldown } from 'vite';
import { build } from 'vite';
import { expect, test } from 'vitest';
import { focusOffset, focusRing } from '../theme/constants.ts';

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

async function dialogRule(): Promise<string> {
  const css = await builtCss();
  return [...css.matchAll(/\.sign-out_dialog__\w+\s*\{([^}]*)\}/g)].map((match) => match[1] ?? '').join('');
}

test('a dialog taller than the viewport scrolls', async () => {
  const dialog = await dialogRule();
  expect(dialog).toMatch(/max-height:\s*100%/);
  expect(dialog).toMatch(/overflow-y:\s*auto/);
});

test('a focus scroll in a dialog leaves room for the focus ring', async () => {
  expect(await dialogRule()).toContain(`scroll-padding-block: calc(${focusRing} + ${focusOffset});`);
});
