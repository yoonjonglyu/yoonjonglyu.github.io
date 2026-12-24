import { test } from 'node:test';
import assert from 'node:assert/strict';
import { belongsToBuild, ownedLegacyCaches, pageCachePrefix } from '../app/sw-policy.ts';
import { isStaticPath } from './retain-previous-static.mjs';

const origin = 'https://archive.ryuislabs.com';
const manifest = ['/_next/static/chunks/app-new.js', '/_next/static/css/main-new.css'];
test('cache only compatible generated HTML', () => {
  assert.equal(belongsToBuild('<script src="/_next/static/chunks/app-new.js"></script><link href="/_next/static/css/main-new.css">', manifest, origin), true);
  assert.equal(belongsToBuild('<script src="/_next/static/chunks/app-old.js"></script>', manifest, origin), false);
  assert.equal(belongsToBuild('<script src="/_next/static/chunks/app-new.js"></script><link href="/_next/static/css/main-old.css">', manifest, origin), false);
  assert.equal(belongsToBuild('<h1>wrong response</h1>', manifest, origin), false);
  assert.equal(belongsToBuild('<script src="https://unrelated.example/_next/static/chunks/app-new.js"></script>', manifest, origin), false);
});

test('only known archive cache names and prefix are migrated', () => {
  assert.deepEqual(ownedLegacyCaches(origin + '/'), ['pages-cache', 'static-resources', 'serwist-precache-v2-' + origin + '/', 'isa-root-archive-precache-v2-' + origin + '/']);
  assert.ok(pageCachePrefix.startsWith('isa-archive-'));
  assert.ok(!ownedLegacyCaches(origin + '/').includes('memo-cache'));
});

test('retention accepts only static assets, not documents or traversal', () => {
  assert.ok(isStaticPath('_next/static/chunks/webpack-hash.js'));
  assert.ok(isStaticPath('_next/static/build-id/_buildManifest.js'));
  for (const path of ['index.html', 'archive/index.txt', 'sw.js', '_next/static/../../index.html', '_next/static//x', '_next/static/..\\x']) assert.equal(isStaticPath(path), false);
});
