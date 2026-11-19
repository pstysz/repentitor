import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Rolldown } from 'vite';
import { build } from 'vite';
import { beforeAll, expect, test } from 'vitest';

const appRoot = fileURLToPath(new URL('.', import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

let output: Rolldown.RolldownOutput;

function assetSource(result: Rolldown.RolldownOutput, fileName: string): string {
  const asset = result.output.find((item) => item.fileName === fileName);
  if (asset?.type !== 'asset') throw new Error(`missing asset ${fileName}`);
  return typeof asset.source === 'string' ? asset.source : new TextDecoder().decode(asset.source);
}

beforeAll(async () => {
  output = (await build({
    configFile: `${appRoot}vite.config.ts`,
    root: appRoot,
    logLevel: 'silent',
    build: { write: false },
  })) as Rolldown.RolldownOutput;
});

test('the build shows the root package version on the page', () => {
  const html = assetSource(output, 'index.html');
  expect(html).toContain(version);
  expect(html).not.toContain('%APP_VERSION%');
});

test('the build writes version.json with the root package version', () => {
  expect(JSON.parse(assetSource(output, 'version.json'))).toEqual({ version });
});
