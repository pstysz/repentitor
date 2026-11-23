import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { vanillaExtractPlugin } from '@vanilla-extract/vite-plugin';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import en from './src/i18n/en.json' with { type: 'json' };
import { tokens } from './src/theme/tokens.generated.ts';

function readRootVersion(): string {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    version: string;
  };
  return version;
}

function versionPlugin(version: string): Plugin {
  return {
    name: 'version',
    transformIndexHtml(html) {
      return html.replaceAll('%APP_VERSION%', version);
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) });
    },
  };
}

function tokensPlugin(): Plugin {
  const values = {
    '%TOKEN_LIGHT_BG%': tokens.colors.light.bg,
    '%TOKEN_LIGHT_INK%': tokens.colors.light.ink,
    '%TOKEN_DARK_BG%': tokens.colors.dark.bg,
    '%TOKEN_DARK_INK%': tokens.colors.dark.ink,
    '%TOKEN_BODY_FONT%': tokens.typography.body.fontFamily,
    '%TOKEN_SPACE_4%': tokens.spacing['space-4'],
    '%TEXT_LOADING%': en['loading.text'],
  };
  return {
    name: 'tokens',
    transformIndexHtml(html) {
      return Object.entries(values).reduce((page, [marker, value]) => page.replaceAll(marker, value), html);
    },
  };
}

export default defineConfig({
  plugins: [react(), vanillaExtractPlugin(), versionPlugin(readRootVersion()), tokensPlugin()],
  test: { environment: 'jsdom', setupFiles: [fileURLToPath(new URL('src/test-setup.ts', import.meta.url))] },
});
