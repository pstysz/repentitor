// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { vanillaExtractPlugin } from '@vanilla-extract/vite-plugin';
import type { Rolldown } from 'vite';
import { build } from 'vite';
import { beforeAll, expect, test } from 'vitest';
import { spinnerStroke } from './constants.ts';

let forcedColorsCss = '';

beforeAll(async () => {
  const [result] = (await build({
    configFile: false,
    logLevel: 'silent',
    plugins: [vanillaExtractPlugin({ identifiers: 'debug' })],
    build: {
      write: false,
      cssMinify: false,
      lib: { entry: fileURLToPath(new URL('button.css.ts', import.meta.url)), formats: ['es'], cssFileName: 'button' },
    },
  })) as Rolldown.RolldownOutput[];
  const asset = result?.output.find((item) => item.fileName === 'button.css');
  if (asset?.type !== 'asset') throw new Error('missing button.css');
  const blocks = String(asset.source).matchAll(/@media \(forced-colors: active\)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g);
  forcedColorsCss = [...blocks].map((match) => match[1]).join('\n');
}, 0);

test.each(['spinner', 'loadingLine'])('forced colors draw the moving bar of %s with a border', (name) => {
  const rule = new RegExp(`\\.button_${name}__\\w+::?after\\s*\\{([^}]*)\\}`).exec(forcedColorsCss)?.[1];
  expect(rule).toContain(`border-top: ${spinnerStroke} solid`);
});
