// «Санегор»: свой сервер в вашем Яндекс Облаке — запуск из терминала Облака (Cloud Shell), O-378.
// Всё создаётся в вашем облаке; автору программы ничего не отправляется. Пропуск к Облаку (IAM-токен) терминал выдаёт сам, он нигде не
// записывается. Повторный запуск ничего не задваивает: уже созданное находится по имени.
import { execFileSync } from 'node:child_process';
import { webcrypto } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const DIST = 'https://my.sanegor.ru/dist';
const BILLING = 'https://console.yandex.cloud/billing';
const say = t => console.log(t);
const logErr = () => {};
class Stop extends Error {}
// запросы — только к API Яндекс Облака; тот же предел 130 с, что у приложений
async function ycBridgeHttp(method, url, token, body) {
  if (!/^https:\/\/[a-z0-9.-]+\.api\.cloud\.yandex\.net\//.test(url)) throw new Error('чужой адрес запроса');
  const r = await fetch(url, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}), body: body == null ? undefined : body, signal: AbortSignal.timeout(130000) });
  return { status: r.status, body: await r.text() };
}
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(bytes) { let c = 0xFFFFFFFF; for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zipStore(files) { // files: [{name, data: string|Uint8Array}] → Uint8Array (метод 0 — без сжатия)
  const enc = new TextEncoder(); const parts = [], central = []; let offset = 0;
  const d = new Date(); const dosTime = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xFFFF, dosDate = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF;
  const u16 = v => [v & 0xFF, (v >> 8) & 0xFF], u32 = v => [v & 0xFF, (v >> 8) & 0xFF, (v >> 16) & 0xFF, (v >>> 24) & 0xFF];
  for (const f of files) {
    const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
    const head = new Uint8Array([0x50, 0x4B, 0x03, 0x04, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(dosTime), ...u16(dosDate), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...name]);
    parts.push(head, data);
    central.push(new Uint8Array([0x50, 0x4B, 0x01, 0x02, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(dosTime), ...u16(dosDate), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...name]));
    offset += head.length + data.length;
  }
  const cdSize = central.reduce((a, c) => a + c.length, 0);
  const end = new Uint8Array([0x50, 0x4B, 0x05, 0x06, ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(offset), ...u16(0)]);
  const total = offset + cdSize + end.length, out = new Uint8Array(total); let p = 0;
  for (const chunk of [...parts, ...central, end]) { out.set(chunk, p); p += chunk.length; }
  return out;
}
const YC = {
  iamToken: 'https://iam.api.cloud.yandex.net/iam/v1/tokens',
  clouds: 'https://resource-manager.api.cloud.yandex.net/resource-manager/v1/clouds',
  folders: 'https://resource-manager.api.cloud.yandex.net/resource-manager/v1/folders',
  sa: 'https://iam.api.cloud.yandex.net/iam/v1/serviceAccounts',
  keys: 'https://iam.api.cloud.yandex.net/iam/aws-compatibility/v1/accessKeys',
  buckets: 'https://storage.api.cloud.yandex.net/storage/v1/buckets',
  fns: 'https://serverless-functions.api.cloud.yandex.net/functions/v1/functions',
  versions: 'https://serverless-functions.api.cloud.yandex.net/functions/v1/versions',
  gws: 'https://serverless-apigateway.api.cloud.yandex.net/apigateways/v1/apigateways',
  triggers: 'https://serverless-triggers.api.cloud.yandex.net/triggers/v1/triggers',
  op: 'https://operation.api.cloud.yandex.net/operations/',
  billing: 'https://billing.api.cloud.yandex.net/billing/v1/billingAccounts',
  oauthLink: 'https://oauth.yandex.ru/authorize?response_type=token&client_id=1a6990aa636648e9b2ef855fa7bec2fb' // публичный клиент Яндекс Облака (как у yc CLI)
};
const ycSleep = ms => new Promise(r => setTimeout(r, ms));
async function ycApi(method, url, token, body) {
  const r = await ycBridgeHttp(method, url, token || null, body === undefined ? null : JSON.stringify(body));
  let j = null; try { j = r.body ? JSON.parse(r.body) : {}; } catch (e) { j = { raw: r.body }; }
  if (r.status >= 400) { const e = new Error((j && (j.message || (j.error && j.error.message))) || ('HTTP ' + r.status)); e.status = r.status; e.body = j; throw e; }
  return j;
}
async function ycOp(op, token, what) { // ждать завершения операции
  let o = op;
  // сборка 472 (O-422): разовый отказ при опросе (429, 5xx, обрыв сети) — не конец: спросить ещё раз, до пяти подряд
  let miss = 0; const from = Date.now();
  for (let i = 0; i < 90 && !(o && o.done) && Date.now() - from < 600000; i++) { await ycSleep(i < 5 ? 1000 : 2000); try { o = await ycApi('GET', YC.op + op.id, token); miss = 0; } catch (e) { if ((e.status && e.status !== 429 && e.status < 500) || ++miss > 5) throw e; } }
  if (!o || !o.done) throw new Error((what || 'операция') + ': не завершилась за отведённое время');
  // сборка 235 (A210-3): opError — Облако само ответило, что операция не выполнена; без него итог неизвестен (опрос не прошёл, время вышло)
  if (o.error) { const e = new Error((what || 'операция') + ': ' + (o.error.message || JSON.stringify(o.error))); e.opError = true; throw e; }
  return o;
}
const ycRand = n => Array.from(crypto.getRandomValues(new Uint8Array(n))).map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
const b64u8 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
async function ycList(url, key, token) {
  const out = []; let pt = '';
  for (let i = 0; i < 30; i++) { const j = await ycApi('GET', url + (pt ? (url.includes('?') ? '&' : '?') + 'pageToken=' + encodeURIComponent(pt) : ''), token); out.push(...(j[key] || [])); pt = j.nextPageToken || ''; if (!pt) break; }
  return out;
}
const ycSaName2 = folderId => 'crm-server-' + String(folderId).toLowerCase().replace(/[^a-z0-9]/g, '').slice(-8);
async function ycStore(url, secret) {
  const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 30000);
  try { const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ secret, action: 'dbver' }), cache: 'no-store', signal: ac.signal }), j = JSON.parse(await r.text()); return j && j.ok === false && /^s3 \d/.test(String(j.error || '')) ? String(j.error) : ''; }
  catch (e) { logErr('yc:store', e); return null; } finally { clearTimeout(tm); }
}
const ycFolderLive = f => !f.status || f.status === 'ACTIVE';
async function ycDeploy(o, log) {
  log = log || (() => {});
  // warn — что не получилось после того, как сам сервер уже готов: подключению это не мешает, пользователю сказано
  const res = { warn: [] };
  // 1. токен доступа к Облаку
  log('Вход в Яндекс Облако…');
  const iam = o.iam || await ycAccess(o.oauth);
  // 2. каталог
  let folderId = o.folderId;
  if (!folderId) {
    const ex = (await ycList(YC.folders + '?cloudId=' + encodeURIComponent(o.cloudId), 'folders', iam)).find(f => f.name === (o.folderName || 'crm'));
    if (ex && !ycFolderLive(ex)) throw new Error('каталог «' + ex.name + '» сейчас удаляется в Облаке. Отмените удаление в консоли или выберите другой каталог');
    if (ex) folderId = ex.id;
    else { log('Создаю каталог «' + (o.folderName || 'crm') + '»…'); const op = await ycOp(await ycApi('POST', YC.folders, iam, { cloudId: o.cloudId, name: o.folderName || 'crm', description: 'Санегор' }), iam, 'каталог'); folderId = op.response.id; }
  }
  res.folderId = folderId;
  // 3. сервисный аккаунт
  log('Сервисный аккаунт crm-server…');
  let sa = (await ycList(YC.sa + '?folderId=' + folderId, 'serviceAccounts', iam)).filter(x => x.name === 'crm-server' || x.name === ycSaName2(folderId)).sort((x, y) => x.name.length - y.name.length)[0];
  if (!sa) {
    const make = async name => (await ycOp(await ycApi('POST', YC.sa, iam, { folderId, name, description: 'Санегор: сервер и коллектор' }), iam, 'сервисный аккаунт')).response;
    // сборка 436 (O-378): имя аккаунта — одно на всё облако, а не на каталог; занято — сервер уже есть в другом каталоге
    try { sa = await make('crm-server'); } catch (e) { if (!/already exists/i.test(String((e && e.message) || ''))) throw e; log('Имя crm-server занято: в этом облаке уже есть сервер программы в другом каталоге. Создаю отдельный — ' + ycSaName2(folderId) + '. Если нужен прежний сервер, вернитесь к выбору каталога'); sa = await make(ycSaName2(folderId)); }
  }
  res.saId = sa.id;
  log('Права сервисного аккаунта…');
  for (const roles of [['storage.editor'], ['functions.functionInvoker', 'serverless.functions.invoker']]) {
    let done = false, lastErr = null;
    for (const roleId of roles) { try { await ycOp(await ycApi('POST', YC.folders + '/' + folderId + ':updateAccessBindings', iam, { accessBindingDeltas: [{ action: 'ADD', accessBinding: { roleId, subject: { id: sa.id, type: 'serviceAccount' } } }] }), iam, 'права ' + roleId); done = true; break; } catch (e) { lastErr = e; if (/already exists|уже/i.test(e.message)) { done = true; break; } } }
    if (!done) throw lastErr;
  }
  // сборка 209 (аудит сборки 208 от 26.10.2026, R1): установка уже есть (функция crm-bridge с версией) — мастер её не пересоздаёт. Прежде
  // каждый запуск выдавал новый статический ключ, новый SECRET и новую версию с заново составленными переменными: STORE_ID, TG_*, POCHTA_*
  // пропадали, другие устройства со старым кодом теряли доступ, а файлы базы (их имена — от прежнего кода) переставали быть видны серверу.
  // Теперь переменные действующей версии читаются и переносятся целиком (и неизвестные мастеру, и секреты Lockbox); новый ключ и бакет не
  // создаются; прочитать версию не удалось — остановка до любых изменений. Новый ключ при сбое новой установки — удаляется.
  const fnFind = async name => (await ycList(YC.fns + '?folderId=' + folderId, 'functions', iam)).find(x => x.name === name) || null;
  const verOf = async (fn, what) => {
    if (!fn) return null;
    try { return await ycApi('GET', YC.versions + ':byTag?functionId=' + encodeURIComponent(fn.id) + '&tag=' + encodeURIComponent('$latest'), iam); }
    catch (e) { if (e.status === 404) return null; if (e.status === 401) throw e; throw new Error(what + ': не удалось прочитать действующую версию (' + e.message + ') — мастер остановлен до изменений, чтобы не заменить код сервера, ключи и настройки'); }
  };
  log('Проверяю, есть ли уже сервер в каталоге…');
  const bridge0 = await fnFind('crm-bridge'), prevB = await verOf(bridge0, 'функция crm-bridge');
  const envB = prevB && prevB.environment && typeof prevB.environment === 'object' ? prevB.environment : null;
  if (prevB) {
    const miss = ['SECRET', 'BUCKET', 'S3_KEY_ID', 'S3_SECRET'].filter(k => !(envB && envB[k]));
    if (miss.length) throw new Error('у функции crm-bridge в каталоге уже есть версия, но без переменных ' + miss.join(', ') + ' — мастер остановлен до изменений; проверьте функцию в консоли Облака («Редактор» → «Переменные окружения») или выберите другой каталог');
  }
  const reuse = !!prevB; res.reused = reuse;
  let s3Secret, secret, newKey = null, keyUnclear = false;
  if (reuse) {
    log('Сервер уже есть — его код, ключ хранилища, бакет и настройки сохраняются, обновляется только программа функции');
    res.s3KeyId = envB.S3_KEY_ID; s3Secret = envB.S3_SECRET; secret = envB.SECRET; res.secret = secret;
    if (envB.BUCKET !== o.bucket) log('Бакет — прежний: ' + envB.BUCKET + ' (имя из поля «Имя бакета» не используется)');
    res.bucket = envB.BUCKET;
    // сборка 472 (O-422): прежде «Сервер работает» говорилось и при удалённом хранилище — связь проверялась без него
    let gone = false; try { await ycApi('GET', YC.buckets + '/' + encodeURIComponent(envB.BUCKET), iam); } catch (e) { if (e.status === 401) throw e; gone = e.status === 404; }
    if (gone) throw new Error('хранилище (бакет) «' + envB.BUCKET + '» этого сервера не найдено в Облаке — база на сервере недоступна. Мастер остановлен до изменений. База на ваших устройствах цела: чтобы создать новый сервер, создайте в консоли Облака новый каталог и выберите его в мастере');
  }
  try {
    if (!reuse) {
      // 4. статический ключ для бакета
      log('Ключ доступа к хранилищу…');
      const key = await ycApi('POST', YC.keys, iam, { serviceAccountId: sa.id, description: 'Санегор: сервер' });
      newKey = key.accessKey && key.accessKey.id;
      res.s3KeyId = key.accessKey && key.accessKey.keyId; s3Secret = key.secret;
      if (!res.s3KeyId || !s3Secret) throw new Error('ключ доступа не выдан');
      // 5. бакет
      log('Бакет ' + o.bucket + '…');
      let hadB = (await ycList(YC.buckets + '?folderId=' + folderId, 'buckets', iam)).find(b => b.name === o.bucket);
      // в списке бакетов часть полей Облако может не отдавать — спросить сам бакет
      if (hadB) { try { hadB = { ...hadB, ...await ycApi('GET', YC.buckets + '/' + encodeURIComponent(o.bucket), iam) }; } catch (e) { if (e.status === 401) throw e; logErr('yc:bucket', e); } }
      const anon = (hadB && hadB.anonymousAccessFlags) || {};
      if (anon.read || anon.list) throw new Error('хранилище (бакет) «' + o.bucket + '» открыто для всех — закройте к нему публичный доступ в консоли Облака или впишите другое имя');
      if (!hadB) {
        try { await ycOp(await ycApi('POST', YC.buckets, iam, { name: o.bucket, folderId, defaultStorageClass: 'STANDARD', maxSize: '5368709120', anonymousAccessFlags: { read: false, list: false, configRead: false } }), iam, 'бакет'); }
        catch (e) { if (/exist|занят/i.test(e.message)) throw new Error('имя бакета «' + o.bucket + '» уже занято в Облаке — придумайте другое'); throw e; }
      }
      // не включилось в прошлый раз — включается при повторе
      if (!hadB || hadB.versioning !== 'VERSIONING_ENABLED') {
        try { await ycOp(await ycApi('PATCH', YC.buckets + '/' + o.bucket, iam, { updateMask: 'versioning', versioning: 'VERSIONING_ENABLED' }), iam, 'версионирование'); } catch (e) { log('Версионирование бакета не включилось (' + e.message + ') — можно включить позже в консоли'); }
      }
      res.bucket = o.bucket;
      secret = ycRand(28); res.secret = secret;
    }
    // 6. код функций из папки раздачи
    log('Код сервера и коллектора из папки обновлений…');
    const dist = o.distBase.replace(/\/+$/, '');
    // v193 (аудит 24.10.2026): запрос к раздаче — с пределом ожидания (правило раздела 3: fetch без signal — дефект); раздача молчит — мастер не висит
    const getText = async f => { const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 60000);
      try { const r = await fetch(dist + '/' + f, { cache: 'no-store', signal: ac.signal }); if (!r.ok) throw new Error('нет файла ' + f + ' в папке обновлений (HTTP ' + r.status + ')'); return await r.text(); }
      catch (e) { if (e && e.name === 'AbortError') throw new Error('папка обновлений не ответила за 60 секунд (файл ' + f + ') — проверьте связь и повторите «Создать сервер»'); throw e; }
      finally { clearTimeout(tm); } };
    // v179 (А6): состав архива — из YC_PKG, того же описания, что запрос для ИИ-помощника
    // сборка 472 (O-422): прежде в функцию уходило всё, что ответила папка обновлений, — и страница ошибки, и пустой файл; работающий сервер
    // останавливался. Сервер и коллектор сверяются с суммой из version.json (её же сверяет загрузчик), у загрузчиков суммы там нет — по виду
    let ver = null; try { ver = JSON.parse((await getText('version.json')).replace(/^\uFEFF/, '')); } catch (e) { logErr('yc:ver', e); log('Сумма кода не проверена: version.json не прочитан'); }
    const sums = ver ? { [ver.serverFile || 'server.js']: ver.serverSha256, [ver.collectorFile || 'collector-sud.mjs']: ver.collectorSha256 } : {};
    const codeOf = async f => { const t = await getText(f), bad = new Error('папка обновлений отдала повреждённый файл ' + f + ' — сервер не изменён, повторите через несколько минут');
      if (!t.trim() || /^\s*</.test(t)) throw bad;
      if (sums[f]) { const h = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))).map(b => b.toString(16).padStart(2, '0')).join(''); if (h !== String(sums[f]).toLowerCase()) throw bad; }
      return t; };
    const pkgZip = async p => { const out = []; for (const f of p.files) out.push({ name: f.name, data: await codeOf(f.src) }); return b64u8(zipStore(out)); };
    const bridgeZip = await pkgZip(YC_PKG.bridge);
    // коллектор читается до первой записи: «остановлен до изменений» должно быть правдой
    let col0 = null, prevC = null, colZip = '';
    if (o.withCollector) { col0 = await fnFind('collector-sud'); prevC = await verOf(col0, 'функция collector-sud'); colZip = await pkgZip(YC_PKG.collector); }
    // 7. функция личного сервера
    const fnOf = async (name, desc) => { let f = await fnFind(name); if (!f) f = (await ycOp(await ycApi('POST', YC.fns, iam, { folderId, name, description: desc }), iam, 'функция ' + name)).response; return f; };
    log('Функция личного сервера…');
    const bridge = bridge0 || await fnOf('crm-bridge', 'Санегор: личный сервер'); res.bridgeId = bridge.id;
    // сборка 454: пока шла подготовка, сервер создал другой запуск — его код не заменяется
    if (!reuse && await verOf(bridge, 'функция crm-bridge')) throw new Error('сервер только что создан другим запуском — повторите: он найдётся и будет подключён');
    // повтор: переменные действующей версии — целиком; недостающие мастеру (FOLDER_ID, UPDATE_URL) дописываются; ключ лицензии — по выбору
    const envNew = reuse ? Object.assign({ FOLDER_ID: folderId, UPDATE_URL: dist }, envB, o.licKey ? { UPDATE_URL: o.licServer, LICENSE_KEY: o.licKey } : {})
      : Object.assign({ SECRET: secret, BUCKET: o.bucket, S3_KEY_ID: res.s3KeyId, S3_SECRET: s3Secret, FOLDER_ID: folderId, UPDATE_URL: dist }, o.licKey ? { UPDATE_URL: o.licServer, LICENSE_KEY: o.licKey } : {}); // v275: с лицензией — обновления только по ключу
    // сборка 235 (аудит 225, A210-3): выданный ключ удаляется только при явном отказе Облака (ответ 4xx на создание версии или ошибка в
    // самой операции). Сеть оборвалась, ответ 5xx, опрос операции не прошёл (403) или время вышло — версия могла быть создана с этим ключом,
    // и удаление оставило бы сервер без доступа к бакету
    let verOp;
    try { verOp = await ycApi('POST', YC.versions, iam, Object.assign({ functionId: bridge.id, runtime: 'nodejs22', entrypoint: 'index.handler', resources: (reuse && prevB.resources) || { memory: '268435456' }, executionTimeout: (reuse && prevB.executionTimeout) || '300s', serviceAccountId: (reuse && prevB.serviceAccountId) || sa.id, content: bridgeZip,
      environment: envNew }, reuse && Array.isArray(prevB.secrets) && prevB.secrets.length ? { secrets: prevB.secrets } : {})); }
    catch (e) { if (!(e.status >= 400 && e.status < 500)) keyUnclear = true; throw e; }
    try { await ycOp(verOp, iam, 'версия сервера'); }
    catch (e) { if (!e.opError) keyUnclear = true; throw e; }
    // два запуска сразу: действует версия другого — его код и остаётся, свой ключ удаляется, повтор подключит к нему
    if (!reuse) { let now = null; try { now = await verOf(bridge, 'функция crm-bridge'); } catch (e) { logErr('yc:again', e); } const s2 = now && now.environment && now.environment.SECRET; if (s2 && s2 !== secret) throw new Error('сервер только что создан другим запуском — повторите: он найдётся и будет подключён'); }
    newKey = null;
    await ycOp(await ycApi('POST', YC.fns + '/' + bridge.id + ':setAccessBindings', iam, { accessBindings: [{ roleId: 'serverless.functions.invoker', subject: { id: 'allUsers', type: 'system' } }] }), iam, 'публичный доступ к серверу');
    res.bridgeUrl = 'https://functions.yandexcloud.net/' + bridge.id;
    // 8. лента календаря (13.10.2026, сервер 187 опубликован): сервер сам отдаёт ленту по ссылке «<адрес функции>?cal=<метка>»; метка —
    // HMAC от секретного кода (sync/calfeed.js, calFeedToken), кода в ссылке нет. Прежний шлюз с маршрутом /cal/{secret} клал в адрес подписки
    // сам секретный код сервера (урок 126) — мастер его больше не создаёт; o.withGateway не используется.
    if (typeof calFeedToken === 'function') { try { res.calUrl = res.bridgeUrl + '?cal=' + await calFeedToken(secret); } catch (e) { logErr('yc:calurl', e); } }
    // 8а. сборка 207 (O-74, этап 3): таймер напоминаний в Telegram — 08:05 по Москве (05:05 UTC), вызывает crm-bridge (remindTick); прежде его
    // создавал пользователь вручную в консоли (лист «Напоминания в Telegram», шаг 3). Находится по имени — повтор не задваивает
    // сборка 472 (O-422): таймер ищется по имени, но мог остаться от удалённой функции — тогда переводится на нынешнюю; пауза — сказать
    const timerOf = async (name, desc, cron, fnId, what) => {
      const had = (await ycList(YC.triggers + '?folderId=' + folderId, 'triggers', iam)).find(t => t.name === name);
      if (!had) { await ycOp(await ycApi('POST', YC.triggers, iam, { folderId, name, description: desc, rule: { timer: { cronExpression: cron, invokeFunctionWithRetry: { functionId: fnId, functionTag: '$latest', serviceAccountId: sa.id } } } }), iam, what); return 'new'; }
      const tm = (had.rule && had.rule.timer) || null, k = tm && (tm.invokeFunctionWithRetry ? 'invokeFunctionWithRetry' : tm.invokeFunction ? 'invokeFunction' : ''), lost = !!k && !!tm[k].functionId && tm[k].functionId !== fnId;
      // сборка 421 (O-352): прежнее расписание мастера (два запуска в день) заменяется; расписание, изменённое пользователем, не трогается
      const old = name === 'collector-timer' && !!tm && String(tm.cronExpression).trim() === COL_CRON_OLD;
      if (lost || old) { await ycOp(await ycApi('PATCH', YC.triggers + '/' + had.id, iam, { updateMask: 'rule', rule: { ...had.rule, timer: { ...tm, ...(old ? { cronExpression: COL_CRON } : {}), ...(lost ? { [k]: { ...tm[k], functionId: fnId, serviceAccountId: sa.id } } : {}) } } }), iam, old ? 'расписание коллектора' : what);
        if (old) log('Расписание коллектора обновлено: четыре запуска утром и четыре днём'); if (lost) log('Таймер ' + name + ' вызывал прежнюю функцию — переведён на нынешнюю'); }
      if (had.status === 'PAUSED') { res.warn.push('Таймер ' + name + ' в Облаке стоит на паузе — сам он запускаться не будет. Включить: консоль Облака → Cloud Functions → «Триггеры»'); return 'pause'; }
      return lost ? 'fix' : 'old';
    };
    const soft = async (what, f) => { try { await f(); } catch (e) { logErr('yc:soft', e); log(what + ' — не получилось: ' + e.message); res.warn.push(what + ' — не получилось: ' + String(e.message || e).replace(/\.$/, '') + '. Сам сервер готов; повторите мастер, когда причина устранена'); } };
    if (o.withRemind) await soft('Таймер напоминаний в Telegram', async () => {
      log('Таймер напоминаний в Telegram (08:05 по Москве)…');
      res.remindTimer = await timerOf('crm-remind-timer', 'Санегор: напоминания в Telegram', '5 5 ? * * *', bridge.id, 'таймер напоминаний');
    });
    // 9. коллектор судов
    if (o.withCollector) await soft('Коллектор судов', async () => {
      log('Функция коллектора судов…');
      const envC = prevC && prevC.environment && typeof prevC.environment === 'object' ? prevC.environment : null;
      // повтор: прежний код коллектора (его знает программа на других устройствах) и прежние переменные; адрес и код сервера — нынешние
      const colSecret = (envC && envC.SECRET) || ycRand(28);
      if (envC && envC.SECRET) log('Коллектор уже есть — его код и переменные сохраняются');
      const col = col0 || await fnOf('collector-sud', 'Санегор: коллектор судов'); res.collectorId = col.id;
      // v189 (аудит сборки 188, R6): NODE_TLS_REJECT_UNAUTHORIZED больше не задаётся — коллектор 3.27 проверяет сертификаты сервера,
      // хранилища и обновлений, послабления TLS — только у сайтов судов *.sudrf.ru внутри него самого
      const envColNew = Object.assign({ BUCKET: res.bucket, PARALLEL: '3', UPDATE_URL: dist }, envC || {}, { SECRET: colSecret, BRIDGE_URL: res.bridgeUrl, BRIDGE_SECRET: secret }, o.licKey ? { UPDATE_URL: o.licServer, LICENSE_KEY: o.licKey } : {});
      delete envColNew.NODE_TLS_REJECT_UNAUTHORIZED;
      await ycOp(await ycApi('POST', YC.versions, iam, Object.assign({ functionId: col.id, runtime: 'nodejs22', entrypoint: 'index.handler', resources: (prevC && prevC.resources) || { memory: '268435456' }, executionTimeout: (prevC && prevC.executionTimeout) || '600s', serviceAccountId: (prevC && prevC.serviceAccountId) || sa.id, content: colZip,
        environment: envColNew }, prevC && Array.isArray(prevC.secrets) && prevC.secrets.length ? { secrets: prevC.secrets } : {})), iam, 'версия коллектора');
      await ycOp(await ycApi('POST', YC.fns + '/' + col.id + ':setAccessBindings', iam, { accessBindings: [{ roleId: 'serverless.functions.invoker', subject: { id: 'allUsers', type: 'system' } }] }), iam, 'публичный доступ к коллектору');
      res.collectorUrl = 'https://functions.yandexcloud.net/' + col.id; res.collectorSecret = colSecret;
      if (o.withTimer) {
        log('Таймер коллектора (07:00–07:45 и 15:00–15:45 по Москве)…');
        await soft('Таймер коллектора', async () => { await timerOf('collector-timer', 'Санегор: сбор с сайтов судов', COL_CRON, col.id, 'таймер'); });
      }
    });
  } catch (e) {
    // ключ хранилища, выданный этим запуском, ни в одну версию не попал — удаляется, чтобы повторы не копили рабочие ключи
    if (newKey && keyUnclear) log('Неясно, создана ли версия сервера, — выданный этим запуском ключ хранилища не удалён: если версия создана, сервер работает с ним. Откройте функцию crm-bridge в консоли Облака: есть новая версия — всё в порядке; нет — ключ можно удалить (сервисный аккаунт crm-server → ключи)');
    else if (newKey) { try { await ycApi('DELETE', YC.keys + '/' + encodeURIComponent(newKey), iam); log('Выданный этим запуском ключ хранилища удалён'); } catch (e2) { logErr('yc:keydel', e2); log('Выданный этим запуском ключ хранилища удалить не удалось — его можно удалить в консоли (сервисный аккаунт crm-server → ключи)'); } }
    throw e;
  }
  log('Готово.');
  return res;
}
const COL_CRON_OLD = '30 4,12 ? * * *', COL_CRON = '0,15,30,45 4,12 ? * * *';
const YC_PKG = { runtime: 'nodejs22', entry: 'index.handler',
  bridge: { name: 'crm-bridge', timeout: 300, files: [{ name: 'index.js', src: 'loader-bridge-index.js' }, { name: 'server.js', src: 'server.js' }] },
  collector: { name: 'collector-sud', timeout: 600, files: [{ name: 'index.js', src: 'loader-collector-index.js' }, { name: 'collector-sud.mjs', src: 'collector-sud.mjs' }] } };
async function ycBilling(cloudId, iam, person) {
  const fail = e => { logErr('yc:billing', e); return e && e.status === 401 ? 'auth' : 'unknown'; };
  let accs; try { accs = await ycList(YC.billing + '?pageSize=100', 'billingAccounts', iam); } catch (e) { return fail(e); }
  if (!accs.length) return person ? 'none' : 'unknown';
  let blind = false;
  for (const a of accs) {
    let L; try { L = await ycList(YC.billing + '/' + encodeURIComponent(a.id) + '/billableObjectBindings?pageSize=1000', 'billableObjectBindings', iam); } catch (e) { if (fail(e) === 'auth') return 'auth'; blind = true; continue; }
    if (L.some(b => b && b.billableObject && b.billableObject.id === cloudId)) return a.active === true ? 'ok' : 'inactive';
  }
  if (!accs.some(a => a.active === true)) return 'inactive';
  return blind || !person ? 'unknown' : 'unbound';
}
const yc = (...a) => execFileSync('yc', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
async function ask(q) { const rl = createInterface({ input: process.stdin, output: process.stdout }); try { return (await rl.question(q)).trim(); } finally { rl.close(); } }
async function pickCloud(iam) {
  const list = await ycList(YC.clouds, 'clouds', iam);
  if (!list.length) throw new Stop('Облака пока нет. Откройте https://console.yandex.cloud, дождитесь, пока оно создастся, и запустите ту же строку ещё раз.');
  if (list.length === 1) return list[0];
  say('Облаков несколько:'); list.forEach((c, i) => say('  ' + (i + 1) + ' — ' + c.name));
  for (let i = 0; i < 3; i++) { const n = Number(await ask('Номер облака, где создать сервер: ')); if (list[n - 1]) return list[n - 1]; say('Нужно число от 1 до ' + list.length); }
  throw new Stop('Облако не выбрано — ничего не создано.');
}
// просматриваются все каталоги: сервер может стоять в любом, и не один. Не просмотрено хоть что-то — ничего не создаётся
async function pickFolder(cloud, iam) {
  const folders = (await ycList(YC.folders + '?cloudId=' + encodeURIComponent(cloud.id), 'folders', iam)).filter(ycFolderLive), found = [];
  for (const f of folders) {
    let fns; try { fns = await ycList(YC.fns + '?folderId=' + encodeURIComponent(f.id), 'functions', iam); }
    catch (e) { throw new Stop('Не удалось просмотреть каталог «' + f.name + '» (' + e.message + ') — неизвестно, есть ли уже сервер. Ничего не создано. Запустите ту же строку ещё раз.'); }
    for (const x of fns) if (x.name === 'crm-bridge') found.push({ f, id: x.id });
  }
  if (!found.length) return '';
  say(found.length === 1 ? 'В этом облаке уже есть сервер программы. Если он ваш — будет обновлён, данные и настройки сохранятся. Чужой не трогайте.' : 'В этом облаке несколько серверов программы. Выберите свой — чужой не трогайте.');
  say('Адрес своего виден в программе: «Синхронизация».');
  found.forEach((x, k) => say('  ' + (k + 1) + ' — каталог «' + x.f.name + '», адрес …/' + x.id));
  for (let k = 0; k < 3; k++) { const n = Number(await ask(found.length === 1 ? 'Это ваш сервер? 1 — да, 0 — ничего не делать: ' : 'Номер своего сервера (0 — ничего не делать): ')); if (n === 0) break; if (found[n - 1]) return found[n - 1].f.id; say('Нужно число от 0 до ' + found.length); }
  throw new Stop('Сервер не выбран — ничего не изменено.');
}
// имя хранилища запоминается: повтор после сбоя берёт то же, а не создаёт второе
const bucketFile = cloudId => path.join(os.homedir(), '.sanegor-' + cloudId);
function bucketName(cloudId) {
  const f = bucketFile(cloudId);
  try { const v = fs.readFileSync(f, 'utf8').trim(); if (/^crm-[a-z0-9]{8}$/.test(v)) return v; } catch (e) { /* первый запуск — файла ещё нет */ }
  const v = 'crm-' + ycRand(8); fs.writeFileSync(f, v + '\n', { mode: 0o600 }); return v;
}
// код для программы: номера функций, их коды и отметка «сервер уже работал»; в конце — контрольная сумма от неполной вставки
function connCode(res) {
  const b = Buffer.from(JSON.stringify([res.bridgeId, res.secret, res.collectorId || '', res.collectorSecret || '', res.reused ? 1 : 0]), 'utf8');
  return 'SNG1.' + b.toString('base64url') + '.' + crc32(b).toString(16).padStart(8, '0');
}
// два запуска сразу (две вкладки терминала) создали бы один сервер с разными кодами — второй останавливается
const LOCK = path.join(os.homedir(), '.sanegor-zapusk'); let locked = false;
function lock() {
  try { const pid = Number(fs.readFileSync(LOCK, 'utf8')); let live = false; try { process.kill(pid, 0); live = pid > 0 && pid !== process.pid; } catch (e) { live = false; }
    if (live) throw new Stop('Создание сервера уже идёт в другой вкладке терминала — дождитесь его конца.'); fs.unlinkSync(LOCK); }
  catch (e) { if (e instanceof Stop) throw e; /* отметки нет — другого запуска нет */ }
  try { fs.writeFileSync(LOCK, String(process.pid), { flag: 'wx' }); locked = true; } catch (e) { throw new Stop('Создание сервера уже идёт в другой вкладке терминала — дождитесь его конца.'); }
}
// оба запуска могли одновременно убрать старую отметку: через полсекунды в ней остаётся номер только одного — второй останавливается
async function lockSure() { await new Promise(r => setTimeout(r, 500)); let v = ''; try { v = fs.readFileSync(LOCK, 'utf8'); } catch (e) { /* отметку убрал другой запуск */ } if (v !== String(process.pid)) { locked = false; throw new Stop('Создание сервера уже идёт в другой вкладке терминала — дождитесь его конца.'); } }
function unlock() { if (locked) { locked = false; try { if (fs.readFileSync(LOCK, 'utf8') === String(process.pid)) fs.unlinkSync(LOCK); } catch (e) { /* уже убрана */ } } }
process.on('SIGINT', () => { unlock(); process.exit(130); });
async function main() {
  lock(); await lockSure();
  say(''); say('«Санегор»: создаю ваш сервер. Это занимает несколько минут, окно не закрывайте.'); say('');
  let iam;
  try { iam = yc('iam', 'create-token').split(/\s+/).find(x => x.startsWith('t1.')); } catch (e) { iam = ''; }
  if (!iam) throw new Stop('Терминал не выдал доступ к Облаку. Эта строка работает только в терминале Облака (Cloud Shell): console.yandex.cloud → слева внизу «Cloud Shell».');
  const cloud = await pickCloud(iam);
  const pay = await ycBilling(cloud.id, iam, true);
  if (pay === 'none') throw new Stop('Нет платёжного аккаунта — без него Яндекс не даёт создать сервер. Откройте ' + BILLING + ' → «Создать аккаунт» → «Физическое лицо» (карта не обязательна: есть «Пополнение вручную»), затем запустите ту же строку ещё раз.');
  if (pay === 'inactive' || pay === 'unbound') say('Внимание: платёжный аккаунт ' + (pay === 'inactive' ? 'не активен' : 'не привязан к этому облаку') + '. Если Яндекс откажет — исправьте здесь: ' + BILLING);
  const folderId = await pickFolder(cloud, iam);
  let res; try { res = await ycDeploy({ iam, cloudId: cloud.id, folderId, folderName: 'crm', bucket: bucketName(cloud.id), withCollector: true, withTimer: true, withRemind: true, distBase: DIST }, t => say('· ' + t)); }
  // имя хранилища занято кем-то в Облаке — следующий запуск возьмёт новое, а не то же самое
  catch (e) { if (/уже занято/.test(String(e && e.message))) { try { fs.unlinkSync(bucketFile(cloud.id)); } catch (e2) { /* отметки нет */ } throw new Stop('Имя хранилища оказалось занято. Запустите ту же строку ещё раз — программа возьмёт другое.'); } throw e; }
  for (const w of res.warn) say('! ' + w);
  let st = null; for (let i = 0; i < 3; i++) { st = await ycStore(res.bridgeUrl, res.secret); if (st === '') break; if (i < 2) await ycSleep(4000); }
  say(''); say('Сервер ' + (st === null ? 'создан, но пока не ответил — код можно вставлять, при ошибке повторите через минуту' : st ? 'отвечает, но не открывает своё хранилище — проверьте его в консоли Облака' : 'работает') + '. Скопируйте код между чертами целиком и вставьте в программу «Санегор»:'); say('────────'); say(connCode(res)); say('────────');
  say('Код открывает доступ к вашему серверу — никому его не пересылайте, включая автора программы.');
  say('После подключения очистите этот экран: команда clear');
}
main().catch(e => {
  say(''); say(e instanceof Stop ? e.message : 'Остановлено: ' + ((e && e.message) || e));
  if (!(e instanceof Stop)) say('Запустите ту же строку ещё раз — уже созданное найдётся. Если снова ошибка, пришлите автору этот текст: кодов и паролей в нём нет.');
  process.exitCode = 1;
}).finally(unlock);
