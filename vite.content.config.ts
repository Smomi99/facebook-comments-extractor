import { defineConfig } from 'vite';
import { resolve } from 'node:path';

/**
 * Secondary Vite build for the content script.
 *
 * Manifest V3 content scripts are executed as classic scripts and therefore
 * cannot contain ES `import` statements. We use Vite library mode with the
 * `iife` format to emit a single, fully self-contained `content.js` file.
 *
 * `emptyOutDir: false` ensures this build does NOT wipe the popup/assets that
 * the primary build (`vite.config.ts`) already produced.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    target: 'es2020',
    sourcemap: false,
    lib: {
      entry: resolve(__dirname, 'src/content/content.ts'),
      formats: ['iife'],
      name: 'FacebookCommentExtractor',
      fileName: () => 'content.js',
    },
    rollupOptions: {
      output: {
        // Keep everything in one file; no shared chunks.
        extend: true,
        inlineDynamicImports: true,
      },
    },
  },
});
