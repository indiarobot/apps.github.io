import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// Built into ../stride so GitHub Pages serves it next to the other pages in this repo.
// base './' keeps every asset path relative, so it works at any Pages URL.
export default defineConfig({
  base: './',
  plugins: [preact()],
  build: { outDir: '../stride', emptyOutDir: true },
  worker: { format: 'es' },
});
