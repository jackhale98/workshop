import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Offline play / install to home screen: emit sw.js listing every file of this build, with a
 * version hashed from those names, so each deploy gets a fresh cache and drops the old one.
 */
function serviceWorker(): Plugin {
  return {
    name: 'workshop-sw',
    apply: 'build',
    generateBundle(_o, bundle) {
      const files = Object.keys(bundle);
      const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [relative('public', join(d, e.name))]));
      const pub = walk('public').map((f) => f.split('\\').join('/'));
      // the 3D spike page and its WASM aren't part of the game yet: don't make every install download them
      const all = ['./', './play/', ...[...files, ...pub].filter((f) => !f.endsWith('.map') && !f.endsWith('.html') && !/spike|\.wasm$|manifold|^shots\/|landing|source-serif|plex-/.test(f))];
      const version = createHash('sha256').update(all.join('|')).digest('hex').slice(0, 12);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: swSource(version, all) });
    },
  };
}

function swSource(version: string, files: string[]) {
  return `// generated at build time — see vite.config.ts
const CACHE = 'workshop-${version}';
const FILES = ${JSON.stringify(files)};
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('workshop-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') {
    // a page (the landing page or the game): newest when online, the cached copy when not
    e.respondWith(fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res; })
      .catch(() => caches.match(req, { ignoreVary: true, ignoreSearch: true }).then((hit) => hit || caches.match(new URL(req.url).pathname.includes('/play') ? './play/' : './', { ignoreVary: true }))));
    return;
  }
  // hashed assets never change: cache first
  // ignoreVary: some hosts send Vary: Origin, and module-script requests carry an Origin header the precache didn't
  e.respondWith(caches.match(req, { ignoreVary: true }).then((hit) => hit || fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; })));
});
`;
}

export default defineConfig(({ mode }) => ({
  plugins: mode === 'single' ? [react(), viteSingleFile()] : [react(), serviceWorker()],
  // relative asset paths so the build works under https://<user>.github.io/<repo>/
  base: './',
  build: {
    outDir: mode === 'single' ? 'dist-single' : 'dist',
    // the 3D spike page ships beside the game so it can be tried on a phone (not in the single-file build)
    rollupOptions: { input: mode === 'single' ? { play: 'play/index.html' } : { landing: 'index.html', play: 'play/index.html', spike: 'spike.html' } },
  },
  test: { globals: true, environment: 'node', include: ['tests/**/*.test.ts'], testTimeout: 30000 },
}));
