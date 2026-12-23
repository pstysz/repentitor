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

async function ruleOf(name: 'dialog' | 'viewport'): Promise<string> {
  const css = await builtCss();
  return [...css.matchAll(new RegExp(`\\.sign-out_${name}__\\w+\\s*\\{([^}]*)\\}`, 'g'))].map((match) => match[1] ?? '').join('');
}

test('the dialog viewport covers the visible area above the keyboard', async () => {
  const viewport = await ruleOf('viewport');
  expect(viewport).toContain('position: fixed;');
  expect(viewport).toContain('inset-inline: 0;');
  expect(viewport).toContain('top: var(--app-top, 0px);');
  expect(viewport).toContain('height: var(--app-h, 100%);');
  expect(viewport).toContain('box-sizing: border-box;');
  expect(viewport).not.toMatch(/(^|;)\s*(inset|bottom):/);
});

test('a dialog taller than the viewport scrolls', async () => {
  const dialog = await ruleOf('dialog');
  expect(dialog).toMatch(/max-height:\s*100%/);
  expect(dialog).toMatch(/overflow-y:\s*auto/);
});

test('a focus scroll in a dialog leaves room for the focus ring', async () => {
  expect(await ruleOf('dialog')).toContain(`scroll-padding-block: calc(${focusRing} + ${focusOffset});`);
});
