import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'node:path';
import pkg from './package.json' with { type: 'json' };

// Noevia UI overhaul, Phase 1 shell (src/v2). Its own config so the legacy client build
// (vite.config.ts, `npm run build`) stays byte-for-byte what it was: no Tailwind plugin there,
// no shared chunks, and nothing from src/v2 in the shipped image until the owner signs off.
//   npm run dev:v2      -> http://localhost:5174/ui-v2.html
//   npm run build:v2    -> dist-v2/ (then `npm run preview:v2`)
//   npm run build       -> also writes ui-v2.html + v2-assets/ into dist/, so the image serves v2 at
//                          /ui-v2.html beside the unchanged legacy client (NOEVIA_SKIP_V2=1 skips it).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Baked into the bundle so the running page can tell whether it is the build the server would serve now (src/shared/stale-shell-guard.ts, #311).
  // Same value as the legacy build and scripts/stamp-icons.cjs (which writes version.json): STAMP_VERSION, else the package version.
  define: { __NOEVIA_BUILD__: JSON.stringify(process.env.STAMP_VERSION || pkg.version) },
  server: {
    port: 5174,
    proxy: {
      '/api': { target: process.env.UI_PROXY_TARGET || 'http://localhost:8021', changeOrigin: true },
    },
  },
  preview: { port: 5174 },
  // public/ (manifest, icons, apple-touch icon, layout-mode.js, v2-boot.js) is copied beside the page so the installed app, the icons and the
  // before-paint scripts are served for it too. The legacy build copies the same files, so a merged dist/ holds one identical copy of each.
  publicDir: resolve(import.meta.dirname, 'public'),
  build: {
    outDir: 'dist-v2',
    // Its own folder, so a v2 build written into the legacy dist/ (scripts/build.cjs) never
    // shares or replaces a legacy asset.
    assetsDir: 'v2-assets',
    rollupOptions: { input: { v2: resolve(import.meta.dirname, 'ui-v2.html') } },
  },
});
