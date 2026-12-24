/* CRM Адвоката (новая версия, /next/) — Service Worker. Отличия от корневого: свой кэш и удаление только своих кэшей.
   CRM Адвоката — Service Worker для надёжной офлайн-работы.
   Кладётся РЯДОМ с файлом приложения (index.html) на том же сайте.

   Что делает:
   • При установке кэширует стартовую страницу (по нескольким адресам сразу),
     чтобы приложение точно открывалось без интернета.
   • Открытие приложения: стартовая страница сразу из кэша, сеть не ждём
     (сборка 254, урок 262). Новая версия приходит вместе с новым sw.js: загружается
     в фоне и включается кнопкой «Обновить» или при следующем запуске.
     Адреса с разными «хвостами» (?utm=…, /index.html, /) сводятся к одному ключу.
     Страницы в кэше нет или открыта другая страница сайта — сначала сеть.
   • Остальные запросы (шрифты и пр.): кэш-первым, обновление в фоне.

   При выходе новой версии приложения поднимите число в CACHE.
*/
const CACHE = 'crm-main-v300'; // новая версия: свой кэш, область /next/
const CACHE_PREFIX = CACHE.replace(/\d+$/, ''); // crm-next-v… в /next/, crm-main-v… на основном адресе: удаляем только СВОИ старые кэши — чужие на том же сайте не трогаем

// Базовый адрес каталога, где лежит SW (работает и в подпапке, и в корне)
const BASE = new URL('./', self.location).pathname;
const START_URLS = [BASE, BASE + 'index.html'];
// основной адрес (переход, п. 10): у /old/ (прежняя программа) и /next/ свои sw; раздача dist/ и apps/ — всегда из сети, без кэша
// 14.10.2026: и в /next/ — запросы программы к /dist/ (apps.json, calendar.json) шли через этот sw «сначала кэш», и программа видела
// прежний файл до следующего открытия
const FOREIGN_DIRS = BASE === '/' ? ['/old/', '/next/', '/next-gpt/', '/dist/', '/apps/'] : ['/dist/', '/apps/'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // Стартовая страница обязана лечь в кэш: иначе установка считается неудачной и остаётся прежний sw (аудит 02.10.2026)
    await c.add(new Request(BASE, { cache: 'reload' }));
    await c.add(new Request(BASE + 'index.html', { cache: 'reload' })).catch(() => {});
    // Новая версия НЕ активируется сама — ждёт подтверждения из приложения
    // (баннер «Доступна новая версия»), чтобы не перезагружать экран посреди работы.
  })());
});

// Активация новой версии по нажатию кнопки «Обновить» в приложении
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE && k.startsWith(CACHE_PREFIX)).map((k) => caches.delete(k)));
    if (self.registration.navigationPreload) {
      try { await self.registration.navigationPreload.disable(); } catch (e) {}
    }
    await self.clients.claim();
  })());
});

async function cachedStart() {
  const c = await caches.open(CACHE);
  for (const u of START_URLS) {
    const r = await c.match(u);
    if (r) return r;
  }
  const any = await c.match(BASE, { ignoreSearch: true });
  return any || undefined;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  if (sameOrigin && FOREIGN_DIRS.some((d) => url.pathname.startsWith(d))) return;
  // сборка 224 (Д-67): чужие адреса (личный сервер, хранилище, сервисы) и запросы «без кэша» — мимо кэша программы: «Проверить» ленты
  // показывал прошлый ответ, снимки базы и файлы документов копились в кэше
  // сборка 227: открытие страницы (navigate) — не «запрос без кэша»: обновление страницы браузер шлёт с cache 'no-cache'/'reload', и без
  // сети программа не открывалась (живой сценарий main); навигация идёт ниже — сначала сеть, без сети — стартовая страница из кэша
  if (!sameOrigin || (req.mode !== 'navigate' && (req.cache === 'no-store' || req.cache === 'reload' || req.cache === 'no-cache'))) return;

  const isNavigation =
    req.mode === 'navigate' ||
    (sameOrigin && (req.headers.get('accept') || '').includes('text/html'));

  if (isNavigation) {
    e.respondWith((async () => {
      // сборка 254 (снимок пользователя 08.11.2026, урок 262): зависшая сеть держала экран «Загрузка…» без предела, отказом она не считается
      if (req.mode === 'navigate' && sameOrigin && (url.pathname === BASE || url.pathname === BASE + 'index.html')) {
        const saved = await cachedStart().catch(() => undefined);
        if (saved) return saved;
      }
      try {
        const resp = await fetch(req);
        // Стартовой в кэше становится только сама программа (урок 39): другая страница в /next/ её не подменит
        if (resp && resp.ok && sameOrigin && (url.pathname === BASE || url.pathname === BASE + 'index.html')) {
          // сборка 461 (аудит 544, № 3): недоступный кэш браузера не мешает отдать страницу, полученную из сети
          const one = resp.clone(), two = resp.clone();
          caches.open(CACHE).then((c) => Promise.all([c.put(BASE, one), c.put(BASE + 'index.html', two)])).catch(() => {});
        }
        return resp;
      } catch (err) {
        const cached = await cachedStart().catch(() => undefined);
        if (cached) return cached;
        return new Response(
          '<!doctype html><meta charset="utf-8"><body style="font-family:sans-serif;padding:24px;color:#333">Приложение ещё не закэшировано для офлайна. Откройте его один раз при наличии интернета.</body>',
          { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        );
      }
    })());
    return;
  }

  e.respondWith((async () => {
    // сборка 446 (аудит 5): только свой кэш — у страниц того же домена (/old/) свои
    const cached = await caches.open(CACHE).then((c) => c.match(req)).catch(() => undefined);
    const network = fetch(req)
      .then((resp) => {
        if (resp && resp.ok) {
          const copy = resp.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return resp;
      })
      .catch(() => cached);
    return cached || network;
  })());
});
// напоминания на устройстве (04.10.2026): нажатие на уведомление открывает программу (вкладку, если она уже открыта)
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const scope = new URL(self.registration.scope).pathname;
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = wins.find((c) => new URL(c.url).pathname.startsWith(scope));
    if (w) return w.focus();
    return self.clients.openWindow(self.registration.scope);
  })());
});
