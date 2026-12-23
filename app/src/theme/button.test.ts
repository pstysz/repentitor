// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { vanillaExtractPlugin } from '@vanilla-extract/vite-plugin';
import type { Rolldown } from 'vite';
import { build } from 'vite';
import { beforeAll, expect, test } from 'vitest';
import { controlBorder, spinnerStroke } from './constants.ts';

let css = '';
let forcedColorsCss = '';
const forcedColorsBlock = /@media \(forced-colors: active\)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g;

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
  css = String(asset.source);
  forcedColorsCss = [...css.matchAll(forcedColorsBlock)].map((match) => match[1]).join('\n');
}, 0);

const barRule = (source: string, name: string) => new RegExp(`\\.button_${name}__\\w+::?after\\s*\\{([^}]*)\\}`).exec(source)?.[1] ?? '';

const dimRules = (source: string) =>
  [...source.matchAll(/(\.button_textButton__[^{}]*)\{([^}]*)\}/g)]
    .filter(([, , body]) => /color-mix\(|GrayText/.test(body ?? ''))
    .map(([, selector]) => selector?.trim());

test.each([
  ['in the page colors', () => css.replace(forcedColorsBlock, '')],
  ['in forced colors', () => forcedColorsCss],
])('a busy text button is not dimmed %s', (_, source) => {
  const selectors = dimRules(source());
  expect(selectors).toHaveLength(1);
  expect(selectors[0]).toMatch(/\[aria-disabled="true"\]:not\([^)]*\[aria-busy="true"\]\)$/);
});

const primaryBase = (source: string) => /\.button_primary__\w+\s*\{([^}]*)\}/.exec(source)?.[1] ?? '';

test('forced colors draw a boundary around a primary button', () => {
  expect(primaryBase(forcedColorsCss)).toContain(`border: ${controlBorder} solid`);
});

test('forced colors gray the boundary of an off primary button that is not busy', () => {
  const [, selector, body] = /\.button_primary__\w+(\[aria-disabled="true"\]:not\([^)]*\))\s*\{([^}]*)\}/.exec(forcedColorsCss) ?? [];
  expect(selector).toContain('[aria-busy="true"]');
  expect(body).toContain('border-color: GrayText');
});

test('a primary button has no border in the page colors', () => {
  expect(primaryBase(css.replace(forcedColorsBlock, ''))).toContain('border: none');
});

test('a busy text button keeps the default cursor', () => {
  expect(css).toMatch(/\.button_textButton__\w+\[aria-disabled="true"\]\s*\{[^}]*cursor: default/);
});

test.each(['spinner', 'loadingLine'])('forced colors draw the moving bar of %s with a border', (name) => {
  expect(barRule(forcedColorsCss, name)).toContain(`border-top: ${spinnerStroke} solid`);
});

test.each(['spinner', 'loadingLine'])('forced colors keep the moving bar of %s inside its box', (name) => {
  const width = Number(/\bwidth: ([\d.]+)%/.exec(barRule(css, name))?.[1]);
  const animation = /animation-name: ([\w-]+)/.exec(barRule(forcedColorsCss, name))?.[1];
  const frames = new RegExp(`@keyframes ${animation}\\s*\\{((?:[^{}]*\\{[^{}]*\\})*)\\s*\\}`).exec(css)?.[1] ?? '';
  const shifts = [...frames.matchAll(/translateX\((-?[\d.]+)%?\)/g)].map((match) => Number(match[1]));
  expect(shifts.length).toBeGreaterThan(1);
  for (const shift of shifts) {
    expect(shift).toBeGreaterThanOrEqual(0);
    expect((width * (100 + shift)) / 100).toBeLessThanOrEqual(100);
  }
});
