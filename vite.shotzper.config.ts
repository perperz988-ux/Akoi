import { defineConfig } from 'vite';

// Builds the Shotzper battle royale (shotzper/) separately from Port Solano.
export default defineConfig({
  root: 'shotzper',
  base: './',
  build: {
    target: 'es2020',
    outDir: '../dist-shotzper',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
    assetsInlineLimit: 0,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
  server: { host: true },
});
