import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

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

export default defineConfig({ plugins: [versionPlugin(readRootVersion())] });
