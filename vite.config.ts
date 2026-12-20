import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// base: './' pour que le site fonctionne aussi bien sur GitHub Pages, sur Huma-Num ou ouvert en local.
export default defineConfig({
  base: './',
  plugins: [svelte()],
  test: { include: ['tests/**/*.test.ts'] },
});
