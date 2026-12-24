import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve, extname, sep } from 'node:path';

const oldRef = process.argv[2];
const out = resolve('out');
const oldFiles = new Set(oldRef ? execFileSync('git', ['ls-tree','-r','-z','--name-only',oldRef], {maxBuffer:64*1024*1024}).toString().split('\0') : []);
const oldBodies = new Map();
const mime = {'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.txt':'text/plain; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2','.svg':'image/svg+xml'};
let generation = oldRef ? 'old' : 'new';
let slow = false;
let blockedChunk = null;
function getFile(name, version) {
  if (version === 'old') {
    if (!oldFiles.has(name)) return;
    if (!oldBodies.has(name)) oldBodies.set(name, execFileSync('git',['show',oldRef+':'+name], {maxBuffer:64*1024*1024}));
    return oldBodies.get(name);
  }
  const target = resolve(out,name);
  if (target.startsWith(out + sep) && existsSync(target) && statSync(target).isFile()) return readFileSync(target);
}
const server=createServer(async (req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const version=generation;
  let name=decodeURIComponent(url.pathname).slice(1);
  if (!name || name.endsWith('/')) name += 'index.html';
  if (name.includes('..') || name.includes('\\')) {res.writeHead(400);return res.end();}
  if (slow && url.searchParams.has('slow')) { console.log('slow request',req.url,req.headers['cache-control']); await new Promise(ok=>setTimeout(ok,8200)); }
  if (blockedChunk && url.pathname === blockedChunk) {res.writeHead(404);return res.end('missing');}
  let body=getFile(name,version);
  if (!body && !extname(name) && getFile(name+'/index.html',version)) {
    res.writeHead(308,{Location:url.pathname+'/'+url.search});return res.end();
  }
  let status=200;
  if (!body) {status=404;name='404.html';body=getFile(name,version) || Buffer.from('Not found');}
  res.writeHead(status,{'Content-Type':mime[extname(name)] || 'application/octet-stream','Cache-Control':'max-age=600','X-Test-Generation':version});
  res.end(body);
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
try {
 const ctx=await browser.newContext();
 let page=await ctx.newPage();
 const main=()=>page.locator('main').first().innerText();
 const waitActive=()=>page.waitForFunction(async()=>(await navigator.serviceWorker.getRegistration())?.active?.state === 'activated',null,{timeout:60000});
 const waitControlled=()=>page.waitForFunction(async()=>{const r=await navigator.serviceWorker.getRegistration(); return Boolean(r?.active && navigator.serviceWorker.controller===r.active && r.active.state==='activated' && !r.waiting);},null,{timeout:30000});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
 await waitActive();
 await page.close();
 await new Promise(ok=>setTimeout(ok,800));
 page=await ctx.newPage();
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
 await waitControlled();
 assert.ok((await main()).length>100);
 // Fill legacy caches in the same isolated origin; unrelated cache must survive.
 await page.evaluate(async()=>{await caches.open('pages-cache');await caches.open('static-resources');await caches.open('unrelated-app-cache');});
 if(oldRef){
  generation='new';
  const oldChunks=[...getFile('index.html','old').toString().matchAll(/<script[^>]+src="([^"]+)"/g)].map(m=>m[1]);
  for(const chunk of oldChunks) assert.ok(getFile(chunk.slice(1),'new'), 'previous build asset missing: '+chunk);
  await page.evaluate(async()=>{await (await navigator.serviceWorker.getRegistration()).update();});
  await page.waitForFunction(async()=>Boolean((await navigator.serviceWorker.getRegistration())?.waiting),null,{timeout:60000});
  console.log('PASS old generation warmed; new worker waiting, previous assets retained');
  await page.close();
  await new Promise(ok=>setTimeout(ok,1500));
  page=await ctx.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
  await waitActive();
  await page.reload({waitUntil:'domcontentloaded'});
  await waitControlled();
  await page.waitForFunction(async()=>!(await caches.keys()).includes('pages-cache'),null,{timeout:30000});
  console.log('activated migration caches',await page.evaluate(()=>caches.keys()));
 }
 assert.ok((await main()).length>100);
 assert.ok((await page.evaluate(()=>caches.keys())).includes('unrelated-app-cache'));
 for(const route of ['/archive/','/work/','/resume/']){
  const r=await page.goto(origin+route,{waitUntil:'domcontentloaded'});assert.equal(r.status(),200);assert.ok((await main()).length>50);
 }
 const r404=await page.goto(origin+'/missing-route/',{waitUntil:'domcontentloaded'});assert.equal(r404.status(),404);
 assert.match(await page.locator('body').innerText(),/404|not found/i);
 const rsc = await page.evaluate(async()=>{const r=await fetch('/archive/__next._head.txt?_rsc=test',{headers:{RSC:'1'}});return {status:r.status,type:r.headers.get('content-type'),body:(await r.text()).slice(0,100)};});
 assert.equal(rsc.status,200);assert.ok(!rsc.type.includes('text/html') && !rsc.body.includes('<!DOCTYPE'));
 console.log('PASS current routes, current RSC payload and proper 404');
 await page.goto(origin+'/?slow=1',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(async()=>{const keys=await caches.keys();for(const k of keys.filter(k=>k.startsWith('isa-archive-pages-v3-'))){const c=await caches.open(k);if(await c.match(location.href))return true;}return false;},null,{timeout:30000});
 slow=true;
 const start=Date.now();const slowResponse=await page.reload({waitUntil:'domcontentloaded'});slow=false;
 console.log('slow elapsed',Date.now()-start, page.url(), slowResponse.url(),slowResponse.fromServiceWorker(),slowResponse.status()); assert.ok(Date.now()-start>=8000,'slow navigation must not replay cached HTML after 7s');
 assert.equal(slowResponse.headers()['x-test-generation'],'new');
 console.log('PASS slow navigation waits for fresh response');
 await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(async()=>{for(const k of (await caches.keys()).filter(k=>k.startsWith('isa-archive-pages-v3-'))){if(await (await caches.open(k)).match(location.href))return true;}return false;},null,{timeout:30000});
 await ctx.setOffline(true);
 await page.reload({waitUntil:'domcontentloaded'});
 assert.ok((await main()).length>100);
 await page.goto(origin+'/never-visited/',{waitUntil:'domcontentloaded'});
 assert.match(await page.locator('body').innerText(),/ISA Archive is offline/);
 console.log('PASS compatible visited page remains readable offline; uncached route gets genuine offline fallback');
 await ctx.setOffline(false);
 // Test early resource recovery without SW pre-cache intercepting the test failure.
 const broken=await browser.newContext({serviceWorkers:'block'});
 const p=await broken.newPage();
 const html=getFile('index.html','new').toString();
 const scripts=[...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m=>m[1]);
 blockedChunk=scripts.find(p=>p.includes('webpack-')) || scripts[0];
 await p.goto(origin+'/',{waitUntil:'domcontentloaded'}).catch(()=>{});
 await p.waitForURL(url=>url.searchParams.has('_isa_reload'),{timeout:30000});
 await p.locator('#isa-recovery').waitFor({state:'visible',timeout:30000});
 const once=p.url();await p.waitForTimeout(600);assert.equal(p.url(),once);
 console.log('PASS failed hashed script triggers one refresh then visible recovery');
 blockedChunk=null;await broken.close();
 console.log('Browser runtime errors during tests:',errors);
}finally{await browser.close();await new Promise(ok=>server.close(ok));}
