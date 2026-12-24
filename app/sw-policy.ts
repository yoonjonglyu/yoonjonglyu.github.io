// Cache ownership and HTML/manifest compatibility are shared with regression tests.
export const pageCachePrefix = 'isa-archive-pages-v3-';

export function ownedLegacyCaches(scope: string): string[] {
  // Names actually used by ISA Archive's prior root-scope worker.
  return ['pages-cache', 'static-resources', 'serwist-precache-v2-' + scope, 'isa-root-archive-precache-v2-' + scope];
}

export function belongsToBuild(html: string, manifestUrls: string[], origin: string): boolean {
  const files = new Set(manifestUrls.map(file => new URL(file, origin).pathname));
  const references = Array.from(html.matchAll(/(?:src|href)=["']([^"']+)["']/gi), match => {
    try { return new URL(match[1], origin); } catch { return null; }
  }).filter(url => url?.origin === origin && url.pathname.startsWith('/_next/static/') &&
    /\.(?:js|css)$/.test(url.pathname));
  // Do not cache an error/empty page or a page that depends on a different
  // deployment's runtime. Old generation assets may still be served online.
  return references.some(url => url.pathname.endsWith('.js')) &&
    references.every(url => files.has(url.pathname));
}
