import { defineConfig } from 'vite';
// Relative paths, so the build works at any address, including a GitHub Pages subfolder
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 1200 } });
