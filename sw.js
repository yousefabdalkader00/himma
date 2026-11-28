/* همّة - service worker: يخلي التطبيق يشتغل من غير إنترنت بعد أول زيارة */
const CACHE = 'himma-offline-v1';
const CORE = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-180.png', './icon-maskable-512.png', './icon.svg'];
/* ملفات التطبيق بس. أي حاجة تانية في نفس الموقع (زي مجلدات تانية) مش بنلمسها. */
const APP_FILES = new Set(['', 'index.html', 'manifest.webmanifest', 'sw.js', 'icon-192.png', 'icon-512.png', 'icon-180.png', 'icon-maskable-512.png', 'icon.svg']);
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Cairo:wght@500;700;900&display=swap';

/* خط Cairo من جوجل: بنخزنه وقت التثبيت عشان الشكل يفضل زي ما هو أوفلاين */
async function warmFonts() {
  try {
    const res = await fetch(FONT_CSS, { mode: 'cors' });
    if (!res || !res.ok) return;
    const css = await res.clone().text();
    const c = await caches.open(CACHE);
    await c.put(FONT_CSS, res);
    const urls = [...css.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map((m) => m[1]);
    await Promise.all(urls.map((u) => fetch(u, { mode: 'cors' })
      .then((r) => { if (r && r.ok) return c.put(u, r); })
      .catch(() => {})));
  } catch (e) {}
}

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(CORE))
      .catch(() => {})
      .then(warmFonts)
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function save(req, res) {
  if (!res) return res;
  if (res.status === 200 || res.type === 'opaque') {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
  }
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  /* خطوط جوجل: من الكاش الأول */
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => save(req, res)).catch(() => hit))
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  const scopePath = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scopePath)) return;
  const rel = url.pathname.slice(scopePath.length);

  if (req.mode === 'navigate') {
    if (rel !== '' && rel !== 'index.html') return; /* صفحة تانية في نفس الموقع: سيبلها الشبكة */
    e.respondWith(
      fetch(req)
        .then((res) => save('./index.html', res.clone()))
        .catch(() => caches.match('./index.html').then((hit) => hit || caches.match('./')))
    );
    return;
  }

  if (!APP_FILES.has(rel)) return;

  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => save(req, res)))
  );
});
