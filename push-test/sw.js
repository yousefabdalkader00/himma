/* همّة - عامل الخدمة: أوفلاين + إشعارات + استقبال إشعارات السيرفر (OneSignal) */
try { importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js"); } catch (e) { /* لو السكربت محجوب التطبيق يفضل شغال بدون إشعارات السيرفر */ }

/* همّة - service worker : أوفلاين + إشعارات */
const CACHE = 'himma-offline-v3';
const NCFG = 'himma-notif-v1';
const CORE = ['./', './index.html', './manifest.webmanifest', './icon.svg', './icon-maskable.svg', './icon-192.png', './icon-96.png'];
/* ملفات التطبيق بس. أي حاجة تانية في نفس الموقع (زي مجلدات تانية) مش بنلمسها. */
const APP_FILES = new Set(['', 'index.html', 'manifest.webmanifest', 'sw.js', 'icon.svg', 'icon-maskable.svg', 'icon-192.png', 'icon-96.png', 'icon-512.png']);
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
      .then((keys) => Promise.all(keys.filter((k) => k.indexOf('himma-offline-') === 0 && k !== CACHE).map((k) => caches.delete(k))))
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

/* ================= إشعارات ================= */
const CFG_URL = () => new URL('notif-config', self.registration.scope).href;
const arS = (n) => String(n).replace(/\d/g, (c) => '٠١٢٣٤٥٦٧٨٩'[c]);

async function readCfg() {
  try {
    const c = await caches.open(NCFG);
    const r = await c.match(CFG_URL());
    if (!r) return null;
    return await r.json();
  } catch (e) { return null; }
}

async function writeCfg(cfg) {
  try {
    const c = await caches.open(NCFG);
    await c.put(CFG_URL(), new Response(JSON.stringify(cfg), { headers: { 'content-type': 'application/json' } }));
  } catch (e) {}
}

function msgFor(cfg, kind) {
  const left = Math.max(0, (cfg.goal || 0) - (cfg.done || 0));
  const nm = cfg.name ? ' يا ' + cfg.name : '';
  if (kind === 'm') return { title: 'صباح الخير' + nm + ' ☀️', body: left ? 'عندك ' + arS(left) + ' مهام النهارده. ابدأ بواحدة صغيرة وهيّج الوحش.' : 'هدفك النهارده خلص بدري. يوم عظيم!' };
  if (kind === 'e') return left ? { title: 'فاضل ' + arS(left) + ' مهام النهارده ⏳', body: 'سلسلتك (' + arS(cfg.streak || 0) + ' يوم) في خطر. مهمة واحدة كفاية قبل ما اليوم يخلص.' } : { title: 'هدف النهارده خلص 🎉', body: 'سلسلتك ' + arS(cfg.streak || 0) + ' يوم. خد مكافأتك وارتاح.' };
  return { title: 'همّة', body: '' };
}

function opts(kind) {
  return {
    tag: 'himma-' + kind,
    icon: new URL('icon-192.png', self.registration.scope).href,
    badge: new URL('icon-96.png', self.registration.scope).href,
    dir: 'rtl',
    lang: 'ar',
    vibrate: [120, 60, 120],
    renotify: true,
    data: { url: self.registration.scope }
  };
}

/* بيفحص التذكيرات لما كروم يصحّي الـ service worker في الخلفية (Periodic Background Sync) */
async function checkReminders() {
  const cfg = await readCfg();
  if (!cfg || !cfg.on) return;
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const today = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
  const fired = cfg.fired || {};
  let changed = false;
  for (const pair of [['m', cfg.morning], ['e', cfg.evening]]) {
    const kind = pair[0], slot = pair[1];
    if (!slot || !slot.on) continue;
    const key = today + '|' + kind;
    if (fired[key]) continue;
    const parts = String(slot.at || '00:00').split(':');
    const due = new Date(now);
    due.setHours(Number(parts[0]) || 0, Number(parts[1]) || 0, 0, 0);
    const late = (now - due) / 60000;
    if (late < 0 || late > 240) continue;
    fired[key] = Date.now();
    changed = true;
    const m = msgFor(cfg, kind);
    try { await self.registration.showNotification(m.title, Object.assign(opts(kind), { body: m.body })); } catch (e) {}
  }
  if (changed) {
    cfg.fired = fired;
    await writeCfg(cfg);
  }
}

self.addEventListener('periodicsync', (e) => {
  if (e.tag === 'himma-reminders') e.waitUntil(checkReminders());
});

/* الصفحة تقدر تطلب إشعار مباشرة */
self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.type === 'himma-notify') {
    e.waitUntil(self.registration.showNotification(d.title, Object.assign(opts('msg'), d.options || {})));
  }
});


/* ====== علامة إن إشعار السيرفر وصل النهارده (عشان الصفحة ما تكررش نفس التذكير) ====== */
const PMARK = () => new URL('push-marks', self.registration.scope).href;

async function markPush(slot) {
  try {
    const c = await caches.open(NCFG);
    let cur = {};
    const r = await c.match(PMARK());
    if (r) { try { cur = await r.json(); } catch (e) {} }
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const day = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
    const next = {};
    next[day + '|' + slot] = true;
    await c.put(PMARK(), new Response(JSON.stringify(next), { headers: { 'content-type': 'application/json' } }));
  } catch (e) {}
}

self.addEventListener('push', (e) => {
  try {
    const txt = e.data ? e.data.text() : '';
    const m = txt.match(/"slot"\s*:\s*"([me])"/);
    if (m) e.waitUntil(markPush(m[1]));
  } catch (err) {}
});

self.addEventListener('notificationclick', (e) => {
  /* إشعارات OneSignal بتتولى بنفسها */
  if (e.notification.data && e.notification.data.onesignal) return;
  e.notification.close();
  const target = (e.notification.data && e.notification.data.url) || self.registration.scope;
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of list) {
      if (c.url.indexOf(self.registration.scope) === 0) {
        try { await c.focus(); return; } catch (err) {}
      }
    }
    await self.clients.openWindow(target);
  })());
});
