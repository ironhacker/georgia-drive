import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';

/** Goes up with every commit. Needs the full git history, so CI checks out with fetch-depth 0. */
const version = Number(execSync('git rev-list --count HEAD').toString());

export default defineConfig({
  // Relative paths, so the build works at any address, including a GitHub Pages subfolder
  base: './', build: { chunkSizeWarningLimit: 1200, rollupOptions: { input: ['index.html', 'about/index.html'] } },
  define: { __VERSION__: version },
  // The running game reads this file to find out whether a newer version has been published
  plugins: [{ name: 'version-file', generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) }); } }],
});
