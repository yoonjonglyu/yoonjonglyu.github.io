import { type PrecacheEntry, Serwist, NetworkOnly } from 'serwist';
import { belongsToBuild, ownedLegacyCaches, pageCachePrefix } from './sw-policy';

declare const self: ServiceWorkerGlobalScope & {
  __SW_MANIFEST: (string | PrecacheEntry)[] | undefined;
};

const entries = self.__SW_MANIFEST ?? [];
const manifestUrls = entries.map(entry => typeof entry === 'string' ? entry : entry.url);
const buildSignature = JSON.stringify(entries.map(entry => typeof entry === 'string' ? entry : [entry.url, entry.revision]).sort());
const pageCacheName = crypto.subtle.digest('SHA-256', new TextEncoder().encode(buildSignature))
  .then(buffer => pageCachePrefix + Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join(''));

const serwist = new Serwist({
  precacheEntries: entries,
  precacheOptions: { cacheName: 'isa-archive-precache-v3', cleanupOutdatedCaches: false },
  // Do not switch workers underneath an open document.
  skipWaiting: false,
  clientsClaim: false,
  navigationPreload: false,
  runtimeCaching: [
    {
      matcher: ({ request, url }) => request.mode === 'navigate' && url.origin === self.location.origin,
      handler: async ({ request, event }) => {
        // Never return old HTML because a connection is merely slow. The HTTP cache
        // must revalidate too, so a prior deployment cannot be replayed online.
        try {
          const response = await fetch(request, { cache: 'no-cache' });
          if (response.ok && response.headers.get('content-type')?.includes('text/html')) {
            const copy = response.clone();
            event.waitUntil((async () => {
              try {
                const html = await copy.text();
                if (!belongsToBuild(html, manifestUrls, self.location.origin)) return;
                const cache = await caches.open(await pageCacheName);
                await cache.put(request, copyResponseFromText(copy, html));
                const keys = await cache.keys();
                await Promise.all(keys.slice(0, -24).map(key => cache.delete(key)));
              } catch {
                // Quota errors must not prevent the network response.
              }
            })());
          }
          return response;
        } catch {
          // Offline only: a visited, build-compatible document or a standalone
          // fallback. Never respond with another route's HTML.
          try {
            const cached = await (await caches.open(await pageCacheName)).match(request);
            if (cached) return cached;
            const offline = await serwist.matchPrecache('/offline.html');
            if (offline) return offline;
          } catch { /* fall back even when Cache Storage is unavailable */ }
          return new Response('ISA Archive is offline. Reconnect and reload.', {
            status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        }
      },
    },
    {
      // The App Router requests static RSC payloads at stable, non-hashed paths.
      // A document fallback is not a valid RSC response.
      matcher: ({ request, url }) => url.origin === self.location.origin &&
        (request.headers.has('rsc') || url.searchParams.has('_rsc') || /\/__next[^/]*\.txt$/.test(url.pathname)),
      handler: new NetworkOnly({ fetchOptions: { cache: 'no-cache' } }),
    },
  ],
});

// A reconstructed response avoids reading a consumed response body; its HTML
// has already been matched against this worker's precache generation.
function copyResponseFromText(response: Response, html: string): Response {
  const headers = new Headers(response.headers);
  headers.delete('content-encoding');
  headers.delete('content-length');
  return new Response(html, { status: response.status, statusText: response.statusText, headers });
}

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const current = await pageCacheName;
    const legacy = ownedLegacyCaches(self.registration.scope);
    const names = await caches.keys();
    await Promise.all(names.filter(name =>
      legacy.includes(name) || (name.startsWith(pageCachePrefix) && name !== current)
    ).map(name => caches.delete(name)));
  })());
});

serwist.addEventListeners();
