/* Dạ Khúc service worker: keeps the app and the library on the device.
 * Built from sw/sw.js by vite.config.ts (BUILD and SHELL are filled in at build time).
 * Strategies follow Workbox / Chrome "Offline Cookbook":
 *   app shell (index.html + this build's JS/CSS/worker/fonts)  precache, cache-first; a new build installs a new worker
 *   index.json, piece.json                                      saved copy at once, server copy checked behind (app reloads its list if changed)
 *   versions/* (never edited in place: a fix is a new version)   saved copy at once, refreshed behind
 *   covers, incipits, sheet page images, review images          stale-while-revalidate
 *   audio stems, previews, piano/drum sound sets                cache-first (Range requests answered from the saved file)
 * Every network fetch is retried (mobile networks drop connections that carry many parallel requests). */
const BUILD = "2026-12-13T18:31:25.829Z";
const SHELL = ["index.html","assets/index-DZ22SClP.css","assets/index-DbQOJRH4.js","assets/SignalsmithStretch-CbWaUqaC.js","assets/ink.worker-DDV86dms.js","assets/verovio.worker-DrYzt1V1.js","manifest.webmanifest","icon.svg","icon-192.png","icon-512.png","fonts/edwin-bold.otf","fonts/edwin-italic.otf","fonts/edwin-roman.woff2"];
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
  const p = net(u, { cache: 'no-cache' }).then(async (r) => {
    if (!ok(r)) return r;
    const txt = await r.clone().text();
    const old = hit ? await hit.clone().text() : null;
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

// "Tải sẵn" / "Tải về máy": the app sends the files every piece needs; light files two at a time, drum stems one at a time after them.
let queue = [], heavyQ = [], running = 0, total = 0, done = 0, bytes = 0, failed = 0;
const isMedia = (h) => /\/audio\/|\/preview\.|\/(pianos|drums|samples)\//.test(h);
async function tell(msg) { for (const cl of await self.clients.matchAll({ type: 'window' })) cl.postMessage(msg); }
const progress = () => tell({ type: 'dk-warm', done, total, bytes, failed, busy: running > 0 || queue.length + heavyQ.length > 0 });

self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.type === 'dk-warm') {
    if (!running && !queue.length && !heavyQ.length) { total = done = bytes = failed = 0; }
    const seen = new Set([...queue, ...heavyQ].map((q) => q.u));
    for (const u of d.urls || []) { const h = new URL(u, SCOPE).href; if (!seen.has(h)) { seen.add(h); (/\/audio\//.test(h) ? heavyQ : queue).push({ u: h, media: isMedia(h) }); total++; } }
    e.waitUntil(pump());
  }
  if (d.type === 'dk-stop') { total -= queue.length + heavyQ.length; queue = []; heavyQ = []; e.waitUntil(progress()); }
  if (d.type === 'dk-status') e.waitUntil(status(d.groups || {}, !!d.quick).then((groups) => e.source && e.source.postMessage({ type: 'dk-status', id: d.id, groups })));
  if (d.type === 'dk-drop') e.waitUntil((async () => {
    for (const u of d.urls || []) { const h = new URL(u, SCOPE).href; for (const n of [C_MEDIA, C_DATA]) await (await caches.open(n)).delete(h); }
    if (e.source) e.source.postMessage({ type: 'dk-dropped', id: d.id });
  })());
});

/** For each group of files: how many and how many bytes are on the device, and the full size (HEAD for the missing ones). */
async function status(groups, quick) {
  const out = {};
  for (const [name, urls] of Object.entries(groups)) {
    const g = { n: urls.length, have: 0, size: 0, haveSize: 0, gone: 0 };
    const missing = [];
    for (const u of urls) {
      const h = new URL(u, SCOPE).href;
      const r = await caches.match(h, { ignoreVary: true });
      if (!r) { missing.push(h); continue; }
      let n = Number(r.headers.get('content-length')) || 0;
      if (!n && !isMedia(h)) n = (await r.blob()).size;
      g.have++; g.haveSize += n; g.size += n;
    }
    g.missing = missing.length;
    if (quick) { out[name] = g; continue; }
    for (let i = 0; i < missing.length; i += 16) {
      // a file the server does not have (404) is not counted: the app already copes without it
      const ns = await Promise.all(missing.slice(i, i + 16).map((h) => fetch(h, { method: 'HEAD' }).then((r) => { if (r.status === 404) { g.gone++; return 0; } return Number(r.headers.get('content-length')) || 0; }).catch(() => 0)));
      g.size += ns.reduce((a, b) => a + b, 0);
    }
    out[name] = g;
  }
  return out;
}

// a new build is installing: stop taking downloads so this worker can hand over (the new one carries on)
self.registration.addEventListener('updatefound', () => { queue = []; heavyQ = []; });
async function pump() {
  const jobs = [];
  if (self.registration.installing || self.registration.waiting) { queue = []; heavyQ = []; }
  while (queue.length ? running < 4 : running < 2 && heavyQ.length) {
    const q = queue.length ? queue.shift() : heavyQ.shift(); running++;
    jobs.push((async () => {
      try {
        const c = await caches.open(q.media ? C_MEDIA : C_DATA);
        if (!(await c.match(q.u))) { const r = await net(q.u); if (ok(r)) { bytes += Number(r.headers.get('content-length')) || 0; await c.put(q.u, r); } else if (r.status !== 404) failed++; }
      } catch { failed++; /* try again next time */ }
      running--; done++;
      await progress();
      await pump();
    })());
  }
  await Promise.all(jobs);
}
