import { defineConfig } from 'vite';
export default defineConfig({
  root: __dirname,
  base: './',
  build: { target: 'es2020', outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 2000, rollupOptions: { output: { inlineDynamicImports: true } } },
});
