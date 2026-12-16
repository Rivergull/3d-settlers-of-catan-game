import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// The source entry is app.html. The repo-root index.html is the *built* single-file game (written by
// scripts/finalize.mjs) so GitHub Pages works whether it deploys from the branch or from Actions.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  server: { open: '/app.html' },
  build: {
    target: 'es2020', assetsInlineLimit: 100000000, cssCodeSplit: false, chunkSizeWarningLimit: 4000,
    rollupOptions: { input: 'app.html' },
  },
  test: { globals: true, environment: 'node', testTimeout: 120000 },
});
