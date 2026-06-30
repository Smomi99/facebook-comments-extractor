import { defineConfig } from 'vite';
import { resolve } from 'node:path';

/**
 * Primary Vite build.
 *
 * Builds the popup (HTML + TypeScript + CSS) as ES modules and copies static
 * assets from `public/` (manifest.json, icons) into the `dist/` output.
 *
 * The content script is built separately as a self-contained IIFE bundle by
 * `vite.content.config.ts`, because Manifest V3 content scripts must be classic
 * scripts (no ES `import` statements at runtime).
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2020',
    sourcemap: false,
    rollupOptions: {
      input: {
        popup: resolve(__dirname, 'src/popup/popup.html'),
      },
      output: {
        entryFileNames: 'assets/[name].js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name].[ext]',
      },
    },
  },
});
