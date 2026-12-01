import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  build: {
    ssr: 'src/index.ts',
    outDir: 'lib',
    target: 'node24',
    emptyOutDir: true,
    rollupOptions: {
      external: [/^firebase-(functions|admin)(\/|$)/, /^node:/],
      output: { format: 'es', entryFileNames: 'index.js', codeSplitting: false },
    },
  },
  ssr: { noExternal: true },
});
