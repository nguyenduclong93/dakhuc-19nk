/* Dạ Khúc service worker: keeps the app and the library on the device.
 * Built from sw/sw.js by vite.config.ts (BUILD and SHELL are filled in at build time).
 * Strategies follow Workbox / Chrome "Offline Cookbook":
 *   app shell (index.html + this build's JS/CSS/worker/fonts)  precache, cache-first; a new build installs a new worker
 *   index.json, piece.json                                      saved copy at once, server copy checked behind (app reloads its list if changed)
 *   versions/* (never edited in place: a fix is a new version)   saved copy at once, refreshed behind
 *   covers, incipits, sheet page images, review images          stale-while-revalidate
 *   audio stems, previews, piano/drum sound sets                cache-first (Range requests answered from the saved file)
 * Every network fetch is retried (mobile networks drop connections that carry many parallel requests). */
const BUILD = "2026-12-25T10:03:22.898Z";
const SHELL = ["index.html","assets/index-DOxCuAqY.css","assets/index-DUvgPcY1.js","assets/SignalsmithStretch-CbWaUqaC.js","assets/ink.worker-DDV86dms.js","assets/verovio.worker-Bh19vnER.js","manifest.webmanifest","icon.svg","icon-192.png","icon-512.png","fonts/edwin-bold.otf","fonts/edwin-italic.otf","fonts/edwin-roman.woff2"];
const C_SHELL = 'dk-shell', C_DATA = 'dk-data', C_MEDIA = 'dk-media', C_EXT = 'dk-ext';
const SCOPE = self.registration.scope; // .../dakhuc-19nk/

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function net(req, init) {
  let last;
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(req, init);
      if (r.status >= 500 || r.status === 429) { last = new Error('HTTP ' + r.status); if (i === 3) return r; }
      else return r;
    } catch (e) { last = e; }
    await wait([400, 1200, 2500][i] || 0);
  }
  throw last;
}
const ok = (r) => r && r.status === 200 && r.type !== 'opaqueredirect';

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(C_SHELL);
    // fresh copies of this build's shell (bypass the HTTP cache so index.html matches the assets)
    await Promise.all(SHELL.map(async (u) => { const r = await net(new Request(new URL(u, SCOPE), { cache: 'reload' })); if (!ok(r)) throw new Error(u); await c.put(new URL(u, SCOPE).href, r); }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keep = new Set(SHELL.map((u) => new URL(u, SCOPE).href));
    const c = await caches.open(C_SHELL);
    for (const k of await c.keys()) if (!keep.has(k.url)) await c.delete(k);
    await self.clients.claim();
    for (const cl of await self.clients.matchAll({ type: 'window' })) cl.postMessage({ type: 'dk-build', build: BUILD, shell: SHELL });
  })());
});

function kind(url) {
  if (url.origin !== location.origin) return /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname) ? 'ext' : null;
  if (!url.href.startsWith(SCOPE)) return null;
  const p = url.pathname.slice(new URL(SCOPE).pathname.length);
  if (p === '' || p === 'index.html') return 'nav';
  if (p === 'sw.js') return null;
  if (/^library\/(index\.json|[^/]+\/piece\.json)$/.test(p)) return 'meta';
  if (/^library\/[^/]+\/(cover[^/]*\.(jpg|png|webp)|incipit\.webp|pages\/|review\/)/.test(p)) return 'swr';
  if (/^library\/[^/]+\/(audio\/|preview\.)|^(pianos|drums|samples)\//.test(p)) return 'media';
  if (/^(assets|fonts|soan)\/|^icon|^manifest/.test(p)) return 'shell';
  return 'swr';
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.cache === 'no-store' || req.cache === 'only-if-cached' && req.mode !== 'same-origin') return;
  const url = new URL(req.url);
  if (req.mode === 'navigate') { if (url.href.startsWith(SCOPE)) e.respondWith(handle('nav', req, url, e)); return; }
  if (url.search && url.origin === location.origin) return; // ?v= checks and other one-off requests go straight to the network
  const k = kind(url);
  if (!k) return;
  e.respondWith(handle(k, req, url, e));
});

const key = (url) => url.href.split('#')[0];

async function handle(k, req, url, e) {
  if (k === 'nav') {
    const hit = await caches.match(new URL('index.html', SCOPE).href, { cacheName: C_SHELL });
    return hit || net(req);
  }
  if (k === 'shell') {
    const hit = await caches.match(key(url));
    if (hit) return hit;
    const r = await net(req);
    if (ok(r)) { const c = await caches.open(C_SHELL); e.waitUntil(c.put(key(url), r.clone())); }
    return r;
  }
  if (k === 'fresh') return fresh(req, url, e);
  if (k === 'meta') return meta(url, e);
  if (k === 'swr' || k === 'ext') return swr(req, url, e, k === 'ext' ? C_EXT : C_DATA);
  return media(req, url, e);
}

async function fresh(req, url, e) {
  const c = await caches.open(C_DATA);
  const hit = await c.match(key(url));
  const p = net(key(url), { cache: 'no-cache' }).then((r) => { if (ok(r)) { const cp = r.clone(); e.waitUntil(c.put(key(url), cp)); } return r; });
  if (!hit) return p;
  e.waitUntil(p.catch(() => {}));
  // up to 1.5 s for the newest copy (a fixed sheet shows at once), then the saved one
  return Promise.race([p.then((r) => (ok(r) ? r : hit)).catch(() => hit), wait(1500).then(() => hit)]);
}

// library list + piece.json: the saved copy at once; when the server's copy differs, the app reloads its list
let metaTimer = 0;
async function meta(url, e) {
  const c = await caches.open(C_DATA);
  const u = key(url);
  const hit = await c.match(u);
  // (12-15) read the saved copy NOW: once `hit` is handed to the page its body is used and hit.clone() throws, which
  // silently killed every update of piece.json/index.json (new fields like "steps" never reached installed apps)
  const oldP = hit ? hit.clone().text().catch(() => null) : Promise.resolve(null);
  const p = net(u, { cache: 'no-cache' }).then(async (r) => {
    if (!ok(r)) return r;
    const txt = await r.clone().text();
    const old = await oldP;
    await c.put(u, r.clone());
    if (old !== null && old !== txt) {
      clearTimeout(metaTimer);
      metaTimer = setTimeout(async () => { for (const cl of await self.clients.matchAll({ type: 'window' })) cl.postMessage({ type: 'dk-data' }); }, 800);
    }
    return r;
  });
  if (hit) { e.waitUntil(p.catch(() => {})); return hit; }
  return p;
}

async function swr(req, url, e, name) {
  const c = await caches.open(name);
  const hit = await c.match(key(url));
  const p = net(req).then((r) => { if (ok(r) || (name === C_EXT && r.type === 'opaque')) { const cp = r.clone(); e.waitUntil(c.put(key(url), cp)); } return r; });
  if (hit) { e.waitUntil(p.catch(() => {})); return hit; }
  return p;
}

async function media(req, url, e) {
  const c = await caches.open(C_MEDIA);
  const hit = await c.match(key(url));
  const range = req.headers.get('range');
  if (hit) return range ? slice(hit, range) : hit;
  if (range) {
    // <audio> asks for pieces: play from the network now, save the whole file for next time
    e.waitUntil(save(c, key(url)).catch(() => {}));
    return net(req);
  }
  const r = await net(key(url));
  if (ok(r)) e.waitUntil(c.put(key(url), r.clone()));
  return r;
}

async function save(c, u) {
  if (await c.match(u)) return 0;
  const r = await net(u);
  if (!ok(r)) throw new Error(u);
  const n = Number(r.headers.get('content-length')) || 0;
  await c.put(u, r);
  return n;
}

async function slice(res, range) {
  const buf = await res.arrayBuffer();
  const m = /bytes=(\d*)-(\d*)/.exec(range);
  let a = m && m[1] ? +m[1] : 0, b = m && m[2] ? +m[2] : buf.byteLength - 1;
  if (m && !m[1] && m[2]) { a = buf.byteLength - +m[2]; b = buf.byteLength - 1; }
  b = Math.min(b, buf.byteLength - 1);
  if (a > b) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${buf.byteLength}` } });
  return new Response(buf.slice(a, b + 1), { status: 206, statusText: 'Partial Content', headers: {
    'Content-Type': res.headers.get('content-type') || 'application/octet-stream',
    'Content-Range': `bytes ${a}-${b}/${buf.byteLength}`, 'Content-Length': String(b - a + 1), 'Accept-Ranges': 'bytes' } });
}

// (12-14) "Tải về máy" downloads now run in the page (engine/offline.ts) and write into the same caches; a worker stopped
// by Android in the middle of a long event no longer stalls them.
