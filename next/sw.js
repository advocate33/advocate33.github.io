/* 03.12.2026: /next/ убран (поручение пользователя). Эта служба заменяет прежнюю: удаляет кэши crm-next-… (кэш основного адреса —
   crm-main-…, его не трогает), снимает себя и переводит открытые окна /next/ на основной адрес. Данные (база) не трогаются. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil((async function () {
    var keys = await caches.keys();
    await Promise.all(keys.filter(function (k) { return k.indexOf('crm-next-') === 0; }).map(function (k) { return caches.delete(k); }));
    await self.registration.unregister();
    var list = await self.clients.matchAll({ type: 'window' });
    list.forEach(function (c) { try { var u = new URL(c.url); c.navigate(new URL('../', self.location).href + u.search + u.hash); } catch (x) {} });
  })());
});
