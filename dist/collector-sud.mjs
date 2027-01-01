#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════
//  КОЛЛЕКТОР СУДОВ для «CRM Адвоката» (v183)
//
//  Что делает: обходит ссылки дел с сайтов судов, извлекает назначенные
//  заседания, результаты и публикации актов и отправляет их как события
//  мониторинга на ВАШ личный сервер (POST /bridge, action=eventsput).
//  CRM забирает их через «Мониторинг → Получить сейчас» и предлагает
//  создать заседание/задачу одним нажатием.
//
//  Поддержано: суды общей юрисдикции ГАС «Правосудие» (*.sudrf.ru),
//  портал судов Москвы (mos-gorsud.ru, mos-sud.ru) и похожие таблицы.
//  КАД Арбитр скриптам недоступен (антибот) — такие ссылки пропускаются
//  с пометкой в журнале; используйте «Электронный страж» (guard.arbitr.ru).
//
//  Запуск:  node collector-sud.mjs            — собрать и отправить
//           node collector-sud.mjs --dry      — собрать, показать, НЕ отправлять
//           node collector-sud.mjs --test     — самопроверка парсера (без сети)
//           node collector-sud.mjs --config путь/к/файлу.json
//
//  Рядом со скриптом должны лежать:
//    collector-config.json      — настройки (образец: collector-config-example.json)
//    дела-для-коллектора.json   — список дел (CRM: Ещё → Мониторинг → Коллектор судов)
//
//  Требуется Node.js 18+ (https://nodejs.org, версия LTS). Зависимостей нет.
//
//  v3.66 (аудит 649): дополнительное решение не сдвигает дату решения; «Отменён — Приговор» — не вынесение; строка списка без ссылки — «прочитано не всё».
//  v3.65: мировые судьи Псковской области (mirsud.pskov.ru): карточка дела, заседания, тексты решений, поиск по УИД и номеру (O-180).
//  Мировые судьи Чечни (*.mirsud-chr.ru), Ставропольского края (stavmirsud.ru), ХМАО (mirsud86.ru) и ЯНАО (mirsud.yanao.ru): карточка дела по ссылке.
//  v3.64: действие egrname — организации и ИП в ЕГРЮЛ / ЕГРИП по названию (egrul.nalog.ru): список для выбора человеком (O-516).
//  v3.63: карточка жалобы на постановление по КоАП (12-…) в районном суде находится по номеру дела.
//  v3.62: вместо списка дел сайт суда показал сбой своей базы (не успела выполнить поиск) — «перегружен, повторите», а не «не распознана» (O-486).
//  v3.61: в действии links строка ФНС без числа фирм — «не прочитано», а не «фирм нет» (O-502).
//  v3.60: действие links — связи компании: руководители и участники (выписка ЕГРЮЛ), учреждённые компании и фирмы человека (pb.nalog.ru); O-502.
//  v3.59: код с картинки — русские буквы, свежая картинка (cpt_ref), без пустых запросов после «нужен код»; листание дальше второй страницы (O-486).
//  v3.58: портал судов Москвы — дело первой инстанции по УИД и по суду с номером (O-487).
//  v3.57: провозглашение приговора — заседание; участников в карточке — до 40; суд без сервера № 1 (O-487).
//  v3.56: участник, чьё имя начинается словом роли («Прокурор … района»), имя до 400 знаков,
//         длинная подпись роли, лицо в материале на портале судов Москвы — по замеру всех судов страны (O-487).
//  v3.55: лицо в судебном материале («Лицо, в отношении которого поступил материал»), по итогам замера всех судов (O-487);
//         реквизиты госпошлины — арбитражные суды, суды Москвы, мировые судьи Петербурга и Псковской области (O-498).
//  v3.54: поиск по УИД, номеру и фамилии на сайтах нового образца; весь архив суда вместо ответа — не находка (O-487).
//  v3.53: сайты судов нового образца — судья-докладчик, итог, осуждённый; «Информация скрыта» — не имя стороны (O-487).
//  v3.52: «История состояний» портала судов Москвы снова читается; номер и дата жалобы в Мосгорсуде (O-487).
//  v3.51: дело первой инстанции по номеру — для дел, где УИД не записан (O-487).
//  v3.50: апелляция по УИД на портале судов Москвы — Мосгорсуд и районные суды по жалобам на мировых судей (O-487).
//  v3.49: код с картинки: действие captcha отдаёт картинку суда, поиск повторяется с кодом, который ввёл человек (O-486).
//  v3.48: опубликованные судебные акты — полным текстом из карточки дела (вкладка «Судебные акты»), в Москве — файлом Word; нужен сервер 217.
//  v3.47: «Найти мои дела» — действие mycases: дела по фамилии в картотеках суда, все страницы, «не проверено» отдельно от «ничего нет».
//  v3.46: сайт суда — по имени домена целиком (не по окончанию); суд Москвы — по адресу страницы mos-gorsud.ru.
//  v3.45: материалы по УИД после решения (судебные расходы и другие) — раз в три дня на сайте суда первой инстанции; действия matstate и matcheck.
//  v3.44: поиск по УИД — и в суде первой инстанции (новый номер после возврата дела или отмены заочного решения).
//  v3.43: список не пройден — следующий запуск таймера (до 3 часов) или программа продолжают с непройденных, итоги складываются; сайт, который не отвечает, не съедает время других судов;
//         время обхода — по остатку времени функции; stale — дела, которые не читаются дольше суток.
//  v3.42: порядок обхода — с давно не проверенных ссылок; не хватило времени — следующий запуск начинает с непройденных (O-343).
//  v3.41: поле weekly перечня — завершённые дела, которые обходятся раз в неделю по таймеру, ради кассационной жалобы (O-319, А2).
//  v3.40: действие egrul — ЕГРЮЛ / ЕГРИП по ИНН и выписка PDF (egrul.nalog.ru) по запросу программы (O-319, п. 4); день сводки — по Москве.
//  v3.39: «ДВИЖЕНИЕ ДЕЛА» — по заголовку таблицы, а не по меню вкладок; карточки «ЖАЛОБА № N» первой инстанции → complaint (вышестоящий суд,
//         дата и итог рассмотрения, возвращение дела); мотивированный акт апелляции и кассации — fullAppeal, fullCass, действия по ходу дела —
//         не акт; повтор при 503 (O-319, п. 1).
//         Проверено 16.12.2026 на настоящих карточках: районные, областной и кассационный суды; гражданские, административные, уголовные дела,
//         дела об административных правонарушениях, материалы.
//  v3.38: реквизиты сторон — ИНН, КПП, ОГРН/ОГРНИП из таблицы сторон и API Assist в карточке дела (реквизиты сторон, выпуск 1).
//  v3.34: действие courtfee — реквизиты госпошлины со страницы суда (sudrf.ru, «Государственная пошлина»); кэш 30 дней; после планового сбора реквизиты перечитываются раз в 28 дней (O-276).
//  v3.33: действие courtinfo — контакты суда (адрес, телефоны, e-mail, часы работы) со страницы суда по ссылке дела; кэш 30 дней (O-178).
//  v3.32: разовое чтение (collectone) — ссылка материала и рассмотрения: pid/cpid, mat, как в плановом сборе; в ответе ver и matOk (O-166).
//  v3.31: признак капчи и блокировки — без <script>, <style>, <noscript>, <template>: настройка «useRecaptcha» в коде каждой карточки
//         mos-gorsud.ru принималась за капчу, и дела судов Москвы не читались (проверка 04.11.2026 по поручению пользователя).
//  v3.30: страница материала (delo_id=1610001): «ДВИЖЕНИЕ МАТЕРИАЛА», «МАТЕРИАЛ № 13-…», «Предмет представления, ходатайства, жалобы»;
//         у ссылки материала (mat) номер основного дела не подставляется (жалоба пользователя 04.11.2026, O-106 шаг 3).
//  v3.29: разбор кода 28.10.2026 — зал в расписании (не «№ п/п»), тексты актов и у ссылок рассмотрений, расписание судьи — событие на
//         каждое дело, судья — по фамилии и инициалам, транспорт судов и на «холодном» процессе, доставка пачками по байтам, тексты и
//         списки дня — с повтором по http и проверкой на капчу, поиск по судам — параллельно с бюджетом 90 с; нужен личный сервер 201
//  v3.28: текст опубликованного судебного акта — в событие (actText, до 30 000 знаков; нужен личный сервер 200); расписание судьи на день
//         ближайшего заседания — событие judgeday (другие дела того же судьи, время, зал); действие courtsearch — поиск дел по фамилии на
//         сайтах судов ГАС «Правосудие» (программа Ш, решение пользователя 28.10.2026). Разбор проверен на образцах страниц, на настоящих
//         сайтах судов из песочницы разработчика — нет.
//  v3.27: проверка сертификатов TLS у процесса включена: личный сервер, хранилище, Telegram, API и обновления проверяются; послабления —
//         только у запросов к сайтам судов *.sudrf.ru через отдельный транспорт (аудит сборки 188 от 22.10.2026, R6).
//  v3.26: «Подготовка дела к рассмотрению» (КоАП, движение дела) — не заседание; беседа и собеседование — заседания (19.10.2026).
//  v3.25: ссылка текущего рассмотрения несёт cpid — событие с proceedingId без смены ключа (аудит сборки 169, А2).
//  v3.24: ссылка рассмотрения дела несёт pid — события этой ссылки с proceedingId, ключ с |p:<id> (аудит 17.10.2026, рассмотрения дела).
//  v3.23: raw.keyVer 2 у события complaint — поколение ключа, чтобы программа отличала новую запись от прежней на сервере (аудит сборки 158, R1).
//  v3.22: вид жалобы входит в ключ события complaint — апелляционная и частная жалобы одного лица в один день не сливаются (аудит сборки 157, A3).
//  v3.21: жалобы в дайджесте Telegram без имён — новые и изменившиеся (слепок хранит состояние жалобы), раздел «Жалобы за 3 дня» (15.10.2026).
//  v3.20: дело на странице узнаётся по УИД и по любому номеру дела из программы (не только своей инстанции); стороны — только из
//         строки таблицы; жалобы (вкладка «ЖАЛОБЫ» кассации, «Обжалование решений» первой инстанции) — событие complaint (15.10.2026).
//  v3.19: код функции — только в теле запроса и сравнивается без утечки по времени; страница суда — не больше 5 МБ; переадресация —
//         только в пределах сайта ссылки и не во внутренние сети; предел ожидания у доставки, бакета и Telegram (аудит 14.10.2026).
//  v3.18: пустой перечень дел принимается (последнее дело снято с наблюдения), сбор по нему — штатно, «дел для обхода нет»;
//         collectone для КАД говорит о СУДиДЕЛО, только если задан SUDODELO_API_KEY (аудит 11.10.2026).
//  v3.17: номер дела ищется без различий в тире, пробелах и «№»; при расхождении названо, какой номер на странице; страница
//         вовсе без номера дела — «не распознана», а не «другое дело».
//  v3.16: честное состояние сбора — state: ok / partial / error и stateText; слепок прошлого прогона — только после доставки
//  v3.15: BRIDGE_URL и BRIDGE_SECRET обрезаются от пробелов и переносов строк; действие bridgecheck — проверка доставки
//  на личный сервер (ping кодом коллектора; коды не передаются и не возвращаются, сравнение по SHA-256)
//  v3.14: исправлено «kind is not defined» — в 3.13 сбор по ссылкам на сайты судов падал (переменная вне области видимости)
//  v3.13: API Assist (service.api-assist.com, ГАС «Правосудие» по ссылке дела) — резервный источник
//  карточки, когда сайт суда не отдал страницу или таблицы не распознаны (API_ASSIST_KEY; режим
//  API_ASSIST_MODE = fallback | primary | off; бесплатный тариф — 200 запросов в месяц).
//  v3: дополнительно парсит «ДВИЖЕНИЕ ДЕЛА» (событие · результат · основание)
//  и УИД дела; тот же файл работает ОБЛАЧНОЙ ФУНКЦИЕЙ Яндекс Облака (handler) —
//  список дел лежит в вашем бакете, сбор идёт по таймеру без компьютера.
//  v3.1: в события добавлены судья (со страницы суда) и инстанция —
//  по итогам сверки полей с открытым API СУДиДЕЛО.
//  v3.2: CORS-заголовки для кнопок серверного сбора в CRM (браузер шлёт preflight).
//  v3.3: Telegram-дайджест после сбора — заседания на ближайшие дни, движение дела,
//  итоги и ошибки — в тот же бот и чат, что у уведомлений CRM (переменные TG_TOKEN, TG_CHAT).
//  Действия функции: linksput (загрузить список дел), collect (собрать сейчас),
//  status (когда собирал и что вышло). Настройка: КОЛЛЕКТОР_СУДОВ_настройка.md.
//  v3.4: (1) строки «Движения дела» с датами судебных актов помечаются raw.act
//  (decision / fullDecision / appeal / cass / inForce) — CRM предлагает записать дату
//  в дело и рассчитать сроки; (2) слепок прошлого прогона (state.json в бакете или
//  collector-state.json рядом) → точные изменения: перенесённые заседания, новые
//  результаты, новые акты — отдельным разделом дайджеста; (3) сеть: один повтор
//  после паузы при сбое, обход разных судов параллельно (до 3), внутри одного
//  суда — по-прежнему последовательно с паузой delayMs.
//  v3.5: КАД Арбитр через открытое API СУДиДЕЛО (api-sudodelo.torkndgov.ru): арбитражные
//  ссылки больше не пропускаются — дело заводится в СУДиДЕЛО (номер, ссылка на КАД, суд;
//  клиент — заглушка, ФИО не передаются), а заседания (event-schedule) и «Движение дела»
//  (progress, HTML) читаются оттуда и превращаются в те же события. Переменные функции /
//  поля конфига: SUDODELO_API_KEY (sudodeloApiKey), SUDODELO_API_URL (необязательно),
//  SUDODELO_AUTOCREATE=0 — не заводить дела автоматически.
//  v3.6: в каждом событии поле crmNumber — номер дела CRM, от ссылки которого оно получено:
//  CRM привязывает событие точно к этому делу (одинаковые номера в разных судах больше не
//  смешиваются). Сверка страницы: если у ссылки в CRM указан номер дела в суде, а на
//  странице его нет — события не отправляются, в журнале и статусе пометка
//  «ссылка ведёт на другое дело» (защита от ссылки, скопированной из чужого дела).
//  v3.7: карточка дела — parseCaseCard снимает со страницы номер, УИД, судью, суд, дату
//  поступления, категорию, результат и стороны; уходит событием casecard (CRM заполняет
//  пустые поля дела). Действие collectone {url, courtNo, number} — разобрать одну ссылку
//  сразу (CRM вызывает после сохранения ссылки в деле): ответ {ok, card, events}.
// ════════════════════════════════════════════════════════════════════
'use strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dns from 'node:dns';
import tls from 'node:tls';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

const COLLECTOR_VER = '3.68';
// v3.27 (аудит сборки 188, R6): сетевые послабления (самоподписанные и просроченные сертификаты, устаревший TLS у многих *.sudrf.ru) —
// ТОЛЬКО у запросов к сайтам судов ГАС «Правосудие» и только через отдельный транспорт (courtDispatcher). Процесс целиком их больше не
// получает: личный сервер (с кодом), хранилище (с IAM-токеном), Telegram, API Assist, СУДиДЕЛО и загрузка обновлений проверяют сертификаты.
// Переменная NODE_TLS_REJECT_UNAUTHORIZED=0, заданная функции прежним мастером, снимается при загрузке модуля: Node читает её при каждом
// соединении, и она отключала проверку у всех соединений процесса (в том числе у загрузчика после первого обновления)
delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
const TLS_RELAXED_SUFFIXES = ['.sudrf.ru'];
function tlsRelaxedFor(host) { const h = String(host || '').toLowerCase().replace(/\.$/, ''); return TLS_RELAXED_SUFFIXES.some(sfx => h === sfx.slice(1) || h.endsWith(sfx)); }
let COURT_DISPATCHER = null, COURT_DISPATCHER_ERR = '';
// транспорт undici (встроен в Node 18+, класс — у глобального диспетчера fetch) с ослабленной проверкой; создаётся один раз.
// Недоступен — страницы судов читаются обычным fetch со строгой проверкой (сайт с плохим сертификатом — повтор по http, как и прежде)
function courtDispatcher() {
  if (COURT_DISPATCHER || COURT_DISPATCHER_ERR) return COURT_DISPATCHER;
  try {
    // v3.29 (Д-54): undici загружается лениво — до первого fetch глобального диспетчера нет; new Headers() загружает его без запроса.
    // Недоступность класса не запоминается: следующий запрос попробует снова
    // v3.35 (O-277): в Node 26 под «.1» — обёртка, а не Agent; настоящий Agent — под «.2». Прежние Node знают только «.1»
    const sym2 = Symbol.for('undici.globalDispatcher.2'), sym = Symbol.for('undici.globalDispatcher.1');
    if (!globalThis[sym2] && !globalThis[sym]) { try { new Headers(); } catch (e) { /* штатно: проверка ниже */ } }
    const g = globalThis[sym2] || globalThis[sym], Agent = g && g.constructor;
    if (typeof Agent !== 'function') { console.log('транспорт для сайтов судов пока не создан: undici Agent недоступен'); return null; }
    COURT_DISPATCHER = new Agent({ connect: { rejectUnauthorized: false, minVersion: 'TLSv1', ciphers: tls.DEFAULT_CIPHERS + ':@SECLEVEL=0' } });
  } catch (e) { COURT_DISPATCHER_ERR = (e && e.message) || String(e); console.log('транспорт для сайтов судов не создан: ' + COURT_DISPATCHER_ERR + ' — сертификаты судов проверяются строго'); }
  return COURT_DISPATCHER;
}
// v3.55: у участков *.msudrf.ru стоит сертификат, выданный на sudrf.ru. Решение пользователя 28.12.2026: принимать его только у этих сайтов и только
// настоящий — цепочка доверия и срок проверяются, имя — sudrf.ru или сам участок. Читается одна страница «Госпошлина»; по http участок не читается
const MS_FEE = '/modules.php?name=govduty', msHost = h => /^([a-z0-9-]+\.)+msudrf\.ru$/.test(h) && h !== 'www.msudrf.ru';
function msCertOk(host, cert) { return tls.checkServerIdentity(host, cert) && tls.checkServerIdentity('sudrf.ru', cert) ? new Error('сертификат сайта участка выдан не для sudrf.ru') : undefined; }
let MS_DISPATCHER = null;
function msDispatcher() {
  if (MS_DISPATCHER) return MS_DISPATCHER; const d = courtDispatcher(), Agent = d && d.constructor;
  return typeof Agent === 'function' ? (MS_DISPATCHER = new Agent({ connect: { rejectUnauthorized: true, checkServerIdentity: msCertOk } })) : null;
}
try { dns.setDefaultResultOrder('ipv4first'); } catch (e) {} // Windows/IPv6 нередко ломает доступ к судам

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ARGS = process.argv.slice(2);
const DRY = ARGS.includes('--dry');
const TEST = ARGS.includes('--test');
const cfgArg = ARGS.indexOf('--config');
const CONFIG_PATH = cfgArg >= 0 && ARGS[cfgArg + 1] ? ARGS[cfgArg + 1] : path.join(DIR, 'collector-config.json');
const LOG_PATH = path.join(DIR, 'collector-log.txt');

// ── мелкие помощники ────────────────────────────────────────────────
const pad2 = n => String(n).padStart(2, '0');
const isoOf = (dmy) => { // «25.09.2026» → «2026-09-25»
  const m = String(dmy || '').match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  return m ? `${m[3]}-${pad2(m[2])}-${pad2(m[1])}` : '';
};
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const shiftISO = (base, days) => { const d = new Date(base + 'T12:00:00'); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function log(line) {
  const stamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const msg = `[${stamp}] ${line}`;
  console.log(msg);
  try { fs.appendFileSync(LOG_PATH, msg + '\n'); } catch (e) { /* журнал необязателен */ }
}

// ── декодирование страниц (sudrf отдаёт windows-1251) ───────────────
const CP1251_HI =
  'ЂЃ‚ѓ„…†‡€‰Љ‹ЊЌЋЏђ‘’“”•–—\u0098™љ›њќћџ\u00A0ЎўЈ¤Ґ¦§Ё©Є«¬\u00AD®Ї' +
  '°±Ііґµ¶·ё№є»јЅѕїАБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ' +
  'абвгдежзийклмнопрстуфхцчшщъыьэюя';
function decode1251(buf) {
  let out = '';
  for (const b of buf) out += b < 0x80 ? String.fromCharCode(b) : CP1251_HI[b - 0x80];
  return out;
}
function decodeBody(buf) {
  const ascii = Buffer.from(buf).toString('latin1');
  const is1251 = /charset\s*=\s*["']?windows-1251/i.test(ascii.slice(0, 4000));
  if (is1251) {
    try { return new TextDecoder('windows-1251').decode(buf); }
    catch (e) { return decode1251(Buffer.from(buf)); }
  }
  return Buffer.from(buf).toString('utf8');
}

// ── разбор HTML без внешних библиотек ────────────────────────────────
function stripTags(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ').trim();
}
function rowsOf(html) { // все <tr> страницы → массив массивов текстов ячеек
  const rows = [];
  const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let m;
  while ((m = trRe.exec(html))) {
    const cells = [];
    const tdRe = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let c;
    // v3.53: приставка вида производства на сайте нового образца — «[Гр.] Судебное заседание», «[Гр.] Отложено»
    while ((c = tdRe.exec(m[1]))) cells.push(stripTags(c[1]).replace(/^\s*\[[А-ЯЁ][а-яё]{1,5}\.\]\s*/, ''));
    if (cells.some(x => x)) rows.push(cells);
  }
  return rows;
}

const RE_DATE = /(\d{1,2}\.\d{1,2}\.\d{4})/;
const RE_TIME = /\b([01]?\d|2[0-3]):([0-5]\d)\b/;
// v3.57: провозглашение приговора — отдельная строка движения со своими датой, временем и залом
const RE_HEARING = /заседани|слушани|беседа|подготовк|рассмотрени|провозглашени\S* приговор/i;
// v3.8: строки движения, которые НЕ заседания, даже если в них есть дата и время: принятие иска к производству, регистрация, передача судье, оформление, сдача в отдел, направление копий, возврат из инстанции
const RE_NOT_HEARING = /принят\S* к производству|принятии (иска|заявления|жалобы)|о принятии|регистрац|передач\S* (материалов|дела)|дело оформлен|сдан\S* в отдел|направлен\S* (копи|дела|в )|возвращен\S* (из|в )|поступлени|вручен|изготовлен|вынесен\S* (определени|постановлени)|определени\S* о (подготовке|назначении|принятии|возбуждении|оставлении|возврат)|назначени\S* дела к/i; // v3.10: «Вынесено определение о подготовке/назначении дела…» — акт судьи, не заседание; собеседование (подготовка дела) остаётся заседанием
// v3.26: подготовка дела или материалов к рассмотрению (к судебному разбирательству) — действие судьи, не заседание; беседа — заседание
const RE_PREP_NOT_HEARING = /подготовк\S* (?:дела |материал\S* )?к (?:рассмотрени|судебн)/i;
function isHearingLabel(t) { const x = String(t || ''); return RE_HEARING.test(x) && !RE_NOT_HEARING.test(x) && !(RE_PREP_NOT_HEARING.test(x) && !/бесед/i.test(x)); }
const RE_ACT_KIND = /решени|постановлени|определени|приговор|судебн\w*\s+акт/i;
const RE_ACT_PUB = /опубликован|размещен|изготовлен/i;
const RE_UID = /\b\d{2}[A-Z]{2}\d{4}-\d{2}-\d{4}-\d{6}-\d{2}\b/; // 77RS0031-01-2026-004567-89

// УИД дела из шапки карточки («Уникальный идентификатор дела»)
function parseUid(html) {
  const m = String(html || '').match(RE_UID);
  return m ? m[0] : '';
}
const norm = s => String(s || '').replace(/\s+/g, ' ').trim();
const h8 = s => crypto.createHash('sha1').update(String(s), 'utf8').digest('hex').slice(0, 8);

// ── v3.7: карточка дела — поля по подписям (ГАС «Правосудие» и портал Москвы) ──
// Страница режется на текстовые ячейки; для каждой подписи берётся следующая непустая ячейка.
function cellsOf(html) {
  return String(html || '').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(td|th|tr|div|p|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .split('\n').map(x => norm(decodeEntities(x))).filter(Boolean);
}
// v3.8: сущности HTML в тексте карточки (&rarr; → «→», &laquo; и числовые)
const ENT = { nbsp: ' ', quot: '"', amp: '&', lt: '<', gt: '>', laquo: '«', raquo: '»', rarr: '→', larr: '←', ndash: '–', mdash: '—', hellip: '…', apos: "'" };
function decodeEntities(t) { return String(t || '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => { if (e[0] === '#') { const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return isFinite(code) && code >= 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : m; } return ENT[e.toLowerCase()] !== undefined ? ENT[e.toLowerCase()] : m; }); }
const CARD_LABELS = {
  number: /^(номер дела( ?[~(\/].{0,20})?|№ дела|дело №|номер дела в суде|номер материала|номер заявления|номер жалобы ?[~\/] ?дела)\s*:?$/i, uid: /^(уникальный идентификатор дела|уид)\s*:?$/i, // v3.12: «Номер дела ~ материала» (ГАС «Правосудие»)
  judge: /^(судья|председательствующий судья|судья, рассматривающий дело|судья-докладчик|судья докладчик|докладчик)\s*:?$/i, registered: /^(дата поступления|дата регистрации|дата поступления в суд|дата поступления дела в (?:апелляционную|кассационную) инстанцию)\s*:?$/i,
  category: /^(категория дела|категория)\s*:?$/i, subject: /^(предмет представления, ходатайства, жалобы|предмет ходатайства|предмет)\s*:?$/i, matKind: /^вид материала\s*:?$/i, result: /^(результат рассмотрения|результат)\s*:?$/i, decided: /^(дата рассмотрения|дело рассмотрено \(выдан приказ\)|дата решения)\s*:?$/i
};
// v3.55: роли судебного материала — только в таблице сторон с заголовком «Вид лица, участвующего в деле»
const MAT_ROLE_RE = /^(лицо, в отношении которого|ф\.\s*и\.\s*о\.? лица$)/i;
const ROLE_RE = /^(привлекаемое лицо|истец|ответчик|третье лицо|заявитель|заинтересованное лицо|должник|взыскатель|административный истец|административный ответчик|представитель|прокурор|потерпевший|подсудимый|обвиняемый)/i;
// v3.20: ячейка рядом с ролью, которая именем быть не может — подписи соседних таблиц и заголовки
const PARTY_NOT_NAME = /^(?:ст\.?|статья|ч\.)\s*\d|^(вышестоящий|нижестоящий)\s+суд|^судебн\S*\s+акт|^(суд|дата|номер|результат|инстанция|категория|статья|перечень)(?![а-яёa-z])|^№|#\d|^вид лица|^лицо$|^фамилия|^наименование/i;
// v3.56: «Прокурор Примерного района», «Представительство…» — имя участника; одно слово роли именем не бывает
const MOS_MAT_RE = /^(?:лицо|осужд[её]нный \(оправданный, обвиняемый\))$/i;
const roleOnly = t => ROLE_RE.test(t) && !/^(?:прокурор\S*|представительств\S*)\s+\S/i.test(t);
function parseCaseCard(html) {
  const cells = cellsOf(html), card = { parties: [] };
  // v3.20: у дат — только ячейка с датой (заголовок таблицы жалоб «Дата поступления» стоит перед «Процессуальный статус заявителя»)
  // v3.31: подпись с латинскими буквами вместо русских («Cудья» на портале Москвы); подпись столбца — не значение
  const LAT = { A: 'А', a: 'а', B: 'В', C: 'С', c: 'с', E: 'Е', e: 'е', H: 'Н', K: 'К', k: 'к', M: 'М', O: 'О', o: 'о', P: 'Р', p: 'р', T: 'Т', X: 'Х', x: 'х', y: 'у' };
  const lab = t => /[а-яё]/i.test(t) ? t.replace(/[AaBCcEeHKkMOoPpTXxy]/g, ch => LAT[ch]) : t;
  const COL_HEAD = /^(дата события|время события|дата размещения|уточнение формулировки|основание назначения|тип судебного|дата и время|документ-основание|вид документа|текст документа)/i;
  const pick = (re, needDate) => { for (let i = 0; i < cells.length - 1; i++) if (re.test(lab(cells[i]))) { if (COL_HEAD.test(cells[i + 1] || '')) continue; const v = cells[i + 1]; if (needDate && !RE_DATE.test(v)) continue; if (v && v.length < 300 && !Object.values(CARD_LABELS).some(r => r.test(v))) return v; } return ''; };
  for (const [k, re] of Object.entries(CARD_LABELS)) { const v = pick(re, k === 'registered' || k === 'decided'); if (v) card[k] = v; }
  if (!card.judge) { const j = pick(/^передано в производство судье\s*:?$/i); if (j && !RE_DATE.test(j)) card.judge = j; }
  // v3.53: итог дела на сайте нового образца; рядом с ним там всегда подпись «Докладчик» или «Районный суд»
  if (!card.result && cells.some(x => /^(докладчик|районный суд)$/i.test(x))) { const r = pick(/^(результат рассмотрения дела|решение)\s*:?$/i); if (r && !RE_DATE.test(r) && !/^уточнение формулировки/i.test(r)) card.result = r; }
  if (!card.uid) card.uid = parseUid(html);
  // v3.12: номер в любом виде — 2-1500/2026, 33а-123/2026, 8Г-12345/2026, 88-1/2026, А11-1234/2026, 02-2485/2026
  // v3.31: и «Ма-2187/2026», «М-6773/2026» (заявление, материал на портале Москвы)
  const RE_CASE_NO = /(?:[АA]\d{2}|\d{1,2}[а-яёa-z]{0,2}|[МM][аa]?)[-–]\d{1,7}\/\d{4}/i;
  if (card.number) { const m = card.number.match(RE_CASE_NO); card.number = m ? m[0].replace(/–/g, '-') : ''; }
  if (!card.number) { // заголовок карточки «ДЕЛО № 33-3331/2026» или «Дело №…» в любой ячейке
    // v3.30: и заголовок материала «МАТЕРИАЛ № 13-392/2026»
    for (const t of cells) { const h = t.match(/(?:^|\s)(?:дело|материал)\s*№\s*([^\s,;]+)/i); if (h) { const m = h[1].match(RE_CASE_NO); if (m) { card.number = m[0].replace(/–/g, '-'); break; } } }
  }
  // v3.30: заголовок «МАТЕРИАЛ № …» стоит вне таблиц — по тексту страницы
  if (!card.number) { const h = String(html || '').replace(/<[^>]+>/g, ' ').match(/материал\s*№\s*([^\s,;<]+)/i); const m = h && h[1].match(RE_CASE_NO); if (m) card.number = m[0].replace(/–/g, '-'); }
  if (!card.number) delete card.number;
  for (const k of ['registered', 'decided']) if (card[k]) { const m = card[k].match(RE_DATE); card[k] = m ? isoOf(m[0]) : ''; }
  const t = String(html || '').match(/<title>([^<]{3,160})<\/title>/i); if (t) card.court = norm(t[1]).replace(/\s*[-–—|].*$/, '');
  // стороны: «Истец: ФИО» одной ячейкой (Москва) или «Вид лица | Лицо» (ГАС) — роль и имя в ОДНОЙ строке таблицы.
  // v3.20 (жалоба 15.10.2026, урок 155): до 3.19 роль и имя брались соседними ячейками всего текста страницы, и роль без имени
  // «прихватывала» первую ячейку следующей вкладки («Вышестоящий суд», «Судебный акт #1 (Решения)» со страницы кассации)
  // v3.38: с реквизитами; запись того же имени без ИНН дополняется, одноимённое лицо с другим ИНН — отдельной записью
  const add = (role, name, req) => {
    name = norm(name); if (!name) return; req = req || {};
    // v3.53: суд скрыл сведения — имени на странице нет
    if (/^(?:информация|данные|сведения|персональные данные)\s+(?:скрыт|изъят)/i.test(name)) return;
    // v3.50: слова программы для дел КоАП
    if (/^привлекаемое лицо/i.test(role)) role = 'Лицо, в отношении которого ведётся производство';
    const same = card.parties.filter(p => p.name === name);
    if (same.some(p => !req.inn || !p.inn || p.inn === req.inn)) { const p = same.find(p => req.inn && p.inn === req.inn) || same.find(p => !p.inn) || same[0]; if (!req.inn || !p.inn || p.inn === req.inn) for (const f of ['inn', 'kpp', 'ogrn']) if (req[f] && !p[f]) p[f] = req[f]; return; }
    card.parties.push({ role, name, ...req });
  };
  for (const c of cells) { const m = c.match(/^(истец|ответчик|третье лицо|заявитель|заинтересованное лицо|должник|взыскатель|административн\S+ истец|административн\S+ ответчик|потерпевший|подсудимый|обвиняемый)\s*:\s*(.{3,120})$/i); if (m) add(cap(m[1]), m[2]); }
  // v3.31: Москва — строка карточки «<div class="left">Подсудимый</div><div class="right">Фамилия И.О.<br>(Ст. …)</div>»
  for (const m of String(html || '').matchAll(/<div class="left">\s*([^<]{3,40}?)\s*<\/div>\s*<div class="right">([\s\S]{0,1500}?)<\/div>/gi)) { const role = norm(decodeEntities(m[1])); const mat = MOS_MAT_RE.test(role); if (!mat && (!ROLE_RE.test(role) || role.length >= 40)) continue; const nm = norm(decodeEntities(String(m[2]).split(/<br\s*\/?>|<p\b/i)[0].replace(/<[^>]+>/g, ' '))); if (nm && !roleOnly(nm) && /[А-Яа-яA-Za-z]{2,}/.test(nm) && nm.length < 400 && !PARTY_NOT_NAME.test(nm)) add(mat ? 'Лицо, в отношении которого поступил материал' : cap(role), nm); }
  // v3.31: Москва — «Стороны»: роль жирным абзацем, имя следом до <br>
  for (const m of String(html || '').matchAll(/<p[^>]*>\s*([^<]{3,40}?)\s*<\/p>\s*([^<]{2,400})/gi)) { const role = norm(decodeEntities(m[1])), nm = norm(decodeEntities(m[2])); if (ROLE_RE.test(role) && !roleOnly(nm) && /[А-Яа-яA-Za-z]{2,}/.test(nm) && !PARTY_NOT_NAME.test(nm)) add(cap(role), nm); }
  const rows = rowsOf(html), cmpRows = complaintRows(rows).idx;
  // v3.38: строка-заголовок с «ИНН» или «ОГРН» задаёт столбцы реквизитов для строк той же ширины до строки-раздела (одна ячейка)
  let hdr = null;
  rows.forEach((rc, ri) => {
    if (cmpRows.has(ri)) return;
    const hi = re => rc.findIndex(x => re.test(x));
    if (hi(/^ИНН$/i) >= 0 || hi(/^ОГРН$/i) >= 0) { hdr = { len: rc.length, vid: hi(/^вид лица, участв/i), name: hi(/^(фамилия|наименование|лицо$)/i), inn: hi(/^ИНН$/i), kpp: hi(/^КПП$/i), ogrn: hi(/^ОГРН$/i), ogrnip: hi(/^ОГРНИП$/i) }; return; }
    if (rc.length === 1) hdr = null;
    const h = hdr && rc.length === hdr.len ? hdr : null, at = j => (h && j >= 0 ? rc[j] : '');
    for (let i = 0; i < rc.length - 1; i++) {
      const c = rc[i], mat = !!h && h.vid === i && MAT_ROLE_RE.test(c); const vid = !!h && h.vid === i; if (!mat && (!ROLE_RE.test(c) || c.length >= (vid ? 160 : 40))) continue;
      const nm = decodeEntities((h && h.name > i ? rc[h.name] : '') || rc.slice(i + 1).find(x => x) || '');
      const own = !!h && h.name > i && !!rc[h.name]; if (nm && (!roleOnly(nm) || (own && /^представител[ья]\s+\S+\s+\S/i.test(nm))) && nm.length < (own ? 400 : 120) && /[А-Яа-яA-Za-z]{2,}/.test(nm) && !PARTY_NOT_NAME.test(nm)) add(mat && /^ф/i.test(c) ? 'Лицо, в отношении которого поступил материал' : cap((vid && !mat && c.length >= 40 ? c.split(',')[0] : c).replace(/\s*:$/, '')), nm, h ? partyReqOf(at(h.inn), at(h.kpp), at(h.ogrn), at(h.ogrnip)) : null);
      break;
    }
  });
  // v3.52: таблица «ЛИЦА» уголовного дела — столбца с ролью в ней нет. Подсудимый — только в первой инстанции (номер «1-…»), дальше роль
  // по странице не видна. На сайте нового образца роль стоит в столбце «Процессуальный статус лица, участвующего в деле»
  // v3.55: на сайте нового образца привлекаемый по делу об АП записан общими словами — узнаётся по своей статье КоАП
  const AP_LICO = /^(?:(?:иное )?физическое лицо|юридическое лицо|должностное лицо|индивидуальный предприниматель)$/i;
  let lic = null;
  rows.forEach((rc, ri) => {
    if (cmpRows.has(ri)) return;
    if (rc.length < 2) { lic = null; return; }
    const at = re => rc.findIndex(x => re.test(x)), nm = at(/^(фамилия \/ наименование|сторона по делу(?: ?\(.*\))?|фио)$/i), st = at(/^процессуальный статус лица/i), ar = at(/^(перечень (?:всех )?статей|список статей)/i);
    if (nm >= 0 && (st >= 0 || (nm === 0 && ar >= 0))) { lic = { len: rc.length, nm, st, ar }; return; }
    if (!lic || rc.length !== lic.len) return;
    const stat = lic.st >= 0 ? norm(rc[lic.st] || '') : '', name = norm(decodeEntities(rc[lic.nm] || '')), role = lic.st >= 0 ? (AP_LICO.test(stat) && lic.ar >= 0 && norm(rc[lic.ar] || '') ? 'Привлекаемое лицо' : stat) : /^0?1-/.test(card.number || '') ? 'Подсудимый' : 'Лицо, в отношении которого ведётся производство';
    if (!name || name.length >= 400 || !/[А-Яа-яA-Za-z]{2,}/.test(name) || /скрыт|изъят/i.test(name) || PARTY_NOT_NAME.test(name) || (lic.st >= 0 && !ROLE_RE.test(role)) || card.parties.some(p => p.name === name)) return;
    add(cap(role), name);
  });
  card.parties = card.parties.slice(0, 40);
  return card;
}
const cap = s => { s = norm(s).toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };
// v3.38: реквизиты стороны — только верного вида; ОГРНИП — в поле ogrn (контрольные цифры проверяет программа)
function partyReqOf(inn, kpp, ogrn, ogrnip) {
  const r = {}, dg = v => String(v || '').replace(/\s+/g, '');
  const i = dg(inn), k = dg(kpp).toUpperCase(), o = dg(ogrn), op = dg(ogrnip);
  if (/^(\d{10}|\d{12})$/.test(i)) r.inn = i;
  if (/^\d{4}[\dA-Z]{2}\d{3}$/.test(k)) r.kpp = k;
  if (/^\d{13}$/.test(o)) r.ogrn = o; else if (/^\d{15}$/.test(op)) r.ogrn = op;
  return r;
}
function buildCardEvent(card, ctx) {
  if (!card || !(card.number || card.uid || card.judge || card.parties.length)) return null;
  const key = ctx.uid || card.uid || ctx.courtNo || ctx.url || '';
  return { externalId: 'card:' + h8(key + '|' + ctx.stage), title: `Карточка дела ${card.number || ctx.courtNo || ''}`.trim(), date: card.registered || todayISO(), eventType: 'casecard',
    courtNo: ctx.courtNo || card.number || '', caseUid: ctx.uid || card.uid || '', judge: card.judge || '', source: 'Коллектор судов', crmNumber: ctx.number || '',
    raw: JSON.stringify({ card, st: ctx.stage || '', url: ctx.url || '' }) };
}

// «ДВИЖЕНИЕ ДЕЛА»: секция карточки → строки {title, date, time, result, basis}
// v3.39: таблица движения. На карточке ГАС «Правосудие» слова «ДВИЖЕНИЕ ДЕЛА» стоят дважды: в меню вкладок и строкой-названием самой
// таблицы; между ними — скрипт печати со строкой «<Table …». Сначала — таблица, в которой эти слова — первая строка; затем — таблица
// сразу после слов: вне меню — любая, после пункта меню — никакая (там вкладка «ДЕЛО»)
function flowTableRows(html) {
  const src = String(html || '').replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' '), low = src.toLowerCase();
  // v3.30: у материала раздел называется «ДВИЖЕНИЕ МАТЕРИАЛА»
  const isName = r => r.length === 1 && /^движение\s+(?:дела|материала)/i.test(r[0]);
  const heads = [...src.matchAll(/ДВИЖЕНИЕ\s+(?:ДЕЛА|МАТЕРИАЛА)/gi)].map(m => m.index);
  for (const i of heads) {
    const open = low.lastIndexOf('<table', i), end = low.indexOf('</table', i);
    if (open < 0 || low.lastIndexOf('</table', i) > open) continue;
    const rows = rowsOf(src.slice(open, end < 0 ? src.length : end));
    if (rows.length && isName(rows[0])) return rows.slice(1);
  }
  for (const i of heads) {
    if (Math.max(low.lastIndexOf('<li', i), low.lastIndexOf('<a ', i)) > Math.max(low.lastIndexOf('</li', i), low.lastIndexOf('</a', i))) continue;
    const mTab = src.slice(i).match(/<table[\s\S]*?<\/table>/i); if (!mTab) continue;
    const rows = rowsOf(mTab[0]); if (rows.length) return isName(rows[0]) ? rows.slice(1) : rows;
  }
  // v3.52: портал судов Москвы — «Движение дела» только на вкладке меню, у таблицы свой заголовок; соседняя «История местонахождения» — не движение
  for (const m of src.matchAll(/<h\d\b[^>]*>\s*История состояний\s*<\/h\d>\s*(<table\b[\s\S]*?<\/table>)/gi)) {
    const rows = rowsOf(m[1]); if (rows.length && rows[0].some(x => /^дата/i.test(x)) && rows[0].some(x => /^состояние/i.test(x))) return rows;
  }
  // v3.52: сайт суда нового образца («Движение дела» — тоже только вкладка): таблица узнаётся по своим столбцам
  for (const m of src.matchAll(/<table\b(?:(?!<table\b)[\s\S])*?<\/table>/gi)) {
    const rows = rowsOf(m[0]); if (rows.length && rows[0].length > 2 && rows[0].some(x => /^наименование события$/i.test(x)) && rows[0].some(x => /^дата(?: события)?$/i.test(x))) return rows;
  }
  return [];
}
function parseFlow(html) {
  const rows = flowTableRows(html);
  if (!rows.length) return [];
  // Карта колонок по строке заголовков; без неё — эвристика по содержимому
  let iT = 0, iD = -1, iTime = -1, iR = -1, iB = -1, start = 0;
  const head = rows[0].map(x => x.toLowerCase());
  if (head.some(x => /наименование|результат|основани/.test(x))) {
    start = 1;
    const f = re => head.findIndex(x => re.test(x));
    // v3.31: «Состояние» — столбец названия в «Истории состояний» портала судов Москвы
    iT = Math.max(0, f(/наименование|событие|^состояние/));
    iD = head.findIndex(x => x.includes('дата') && !x.includes('размещ'));
    iTime = f(/время/);
    iR = f(/результат/);
    iB = f(/основани/);
  }
  const out = [];
  for (const cells of rows.slice(start)) {
    const title = norm(cells[iT] || cells[0] || '');
    let date = '';
    if (iD >= 0) { const mm = (cells[iD] || '').match(RE_DATE); date = mm ? mm[1] : ''; }
    else { const anyD = cells.find(x => RE_DATE.test(x)); date = anyD ? anyD.match(RE_DATE)[1] : ''; }
    if (!title || !date || /^судья/i.test(title)) continue;
    const time = (iTime >= 0 && RE_TIME.test(cells[iTime] || '')) ? cells[iTime].match(RE_TIME)[0]
               : ((cells.join(' ').match(RE_TIME) || [])[0] || '');
    out.push({ title, date, time,
      result: iR >= 0 ? norm(cells[iR] || '') : '',
      basis:  iB >= 0 ? norm(cells[iB] || '') : '' });
  }
  return out;
}

// События «движения дела»: merge на сервере идёт по source+externalId,
// хэш считается ТОЛЬКО от даты и названия — появившийся результат/основание
// обновит существующую запись, а не создаст дубль (механика CRM v190)
// v3.4: какой судебный акт описывает строка движения — по названию и результату, с учётом инстанции карточки
// v3.39: мотивированный акт апелляции и кассации — своя метка (fullAppeal, fullCass): с меткой fullDecision программа записала бы его дату
// в поле мотивированного решения первой инстанции; итог заседания вышестоящего суда («РЕШЕНИЕ оставлено БЕЗ ИЗМЕНЕНИЯ») — в основании
const ACT_STEP_RE = /(?:^|\s)о (?:подготовке|назначении(?! административн| наказани)|переходе|принятии|возбуждении|отложении|приостановлении|возобновлении|истребовании|продлении|передаче|привлечении|восстановлении)|без движени|совещательн|отправк|направлен\S* копи|вручен/;
function flowActKind(title, result, stage, basis) {
  const t = `${title || ''} ${result || ''}${/вынесен/i.test(result || '') ? ' ' + (basis || '') : ''}`.toLowerCase();
  const isApp = /апелляц/i.test(stage || ''), isCass = /кассац/i.test(stage || ''), name = String(title || '').toLowerCase(), own = `${name} ${result || ''}`.toLowerCase();
  // отмена заочного решения — не дата решения: вид строки узнаёт программа (crmZaochActOf)
  if (/заочн\S* решени/.test(name) && /отмен/.test(name)) return '';
  // действия суда по ходу дела (подготовка, назначение, копии, «удалился для постановления приговора») — не итоговый акт. Метка none (как
  // у строк КАД) — там, где программа без метки приняла бы название строки за акт
  if (ACT_STEP_RE.test(own)) return ((isApp || isCass) && /вынесен|без движени|принят\S* к |возбужден/.test(name)) || /заочн\S* решени|приговор|вынесен\S* решени/.test(name) ? 'none' : '';
  // «ВЫНЕСЕНО РЕШЕНИЕ (ОПРЕДЕЛЕНИЕ)» — так областной суд пишет итог апелляции по уголовному делу
  if ((isApp || isCass) && /вынесено решение \(определение\)/.test(own)) return isApp ? 'appeal' : 'cass';
  // КоАП: итог дела — постановление
  if (!isApp && !isCass && /вынесен\S* постановлени\S* о (?:назначении (?:административн|наказани)|прекращении производства)/.test(own)) return 'decision';
  if (/мотивированн\S* (решени|приговор)|решени\S* в окончательной форме|окончательн\S* форм/.test(t)) return isApp ? 'fullAppeal' : isCass ? 'fullCass' : 'fullDecision';
  if (/вступил\S* в законную силу/.test(t)) return 'inForce';
  if (isCass && /(вынесен\S* (кассационн\S* )?(определени|постановлени)|оставлен\S* без изменени|отменен|изменен|жалоба оставлена)/.test(t)) return 'cass';
  if (isApp && /(вынесен\S* (апелляционн\S* )?(определени|постановлени)|оставлен\S* без изменени|отменен|изменен|жалоба оставлена)/.test(t)) return 'appeal';
  if (!isApp && !isCass && /(вынесен\S* решени|решение вынесен|решение по делу|вынесен\S* приговор|постановлен\S* приговор|вынесен\S* постановлени\S* по делу|производство прекращен|без рассмотрения|заочн\S* решени)/.test(t)) return 'decision';
  return '';
}
function buildFlowEvents(flow, ctx) {
  const key = ctx.uid || ctx.courtNo || ctx.number || ctx.url || '';
  const ev = [];
  for (const f of flow) {
    const dISO = isoOf(f.date);
    if (!dISO) continue;
    const raw = {};
    if (f.result) raw.result = f.result;
    if (f.basis) raw.basis = f.basis;
    if (f.time) raw.time = f.time;
    if (ctx.stage) raw.st = ctx.stage; // инстанция: лента дела объединяет все инстанции
    const act = flowActKind(f.title, f.result, ctx.stage, f.basis); if (act) raw.act = act; // v3.4
    ev.push({
      externalId: `flow:${key}:${h8(dISO + '|' + norm(f.title).toLowerCase())}`,
      title: f.title, date: dISO, eventType: 'caseflow',
      courtNo: ctx.courtNo || '', caseUid: ctx.uid || '', judge: ctx.judge || '', source: 'Коллектор судов', crmNumber: ctx.number || '', court: ctx.court || '',
      raw: JSON.stringify(raw)
    });
  }
  return ev;
}

// ── v3.20: жалобы — вкладка «ЖАЛОБЫ» кассационных судов, «ОБЖАЛОВАНИЕ РЕШЕНИЙ, ОПРЕДЕЛЕНИЙ (ПОСТ.)» первой инстанции ──
// Таблица узнаётся по строке заголовков: столбец со словом «жалоб…» и столбец «Дата поступления…»; столбцы — по словам
// заголовков, порядок и число столбцов не важны. Разметка настоящей страницы 2kas.sudrf.ru не проверена (сайт закрыт для
// роботов): названия столбцов — со снимка пользователя 15.10.2026; первая инстанция — по памяти о ГАС «Правосудие».
const CMP_COLS = [['date', /^дата поступления(?! исправл)/], ['kind', /вид жалоб|вид обращ/], ['by', /кем подан|лиц[оа],? подавш|подавш\S* жалоб/],
  ['status', /процессуальн\S* (статус|положени)/], ['result', /^результат/], ['noMotion', /без движени/], ['fixDue', /срок (для )?устранени/],
  ['fixed', /исправленн/], ['sentUp', /направлени\S* (дела )?в вышестоящ/], ['decided', /вынесени\S* определени|по итогам/], ['returned', /возврат/],
  ['toStudy', /передачи жалобы/], ['withCase', /истребовани/]];
function complaintHeadCols(cells) {
  const head = cells.map(x => String(x || '').toLowerCase());
  if (cells.length < 2 || !head.some(h => /жалоб/.test(h)) || !head.some(h => /^дата поступления/.test(h))) return null;
  const col = {}; for (const [k, re] of CMP_COLS) { const i = head.findIndex(h => re.test(h)); if (i >= 0) col[k] = i; }
  return col.date === undefined || (col.by === undefined && col.kind === undefined) ? null : col;
}
// v3.39: карточка жалобы первой инстанции: «ЖАЛОБА № 1*», строки «подпись — значение» и таблица «ДВИЖЕНИЕ ЖАЛОБЫ»
const CMP_CARD_HEAD = /^(?:жалоба|представление)\s*№\s*\d+/i;
const CMP_ROLE_MORE = /^(?:осужд|оправдан|защитник|адвокат$|адвокат \(|иное лицо|иные лица|законный представит|государственный обвинитель|частный обвинитель|гражданский (?:истец|ответчик)|административн|лицо, )/i;
const CMP_CARD_FIELDS = [['kind', /^вид жалобы/i], ['who', /^заявитель/i], ['upCourt', /^вышестоящий суд/i], ['upDate', /^назначено в вышестоящий суд на дату/i],
  ['upTime', /^назначено в вышестоящий суд на время/i], ['upDecided', /^дата рассмотрения жалобы/i], ['upResult', /^результат обжалования/i], ['fixDue', /срок\S* (?:для )?устранени/i]];
// из карточки — запись того же вида, что из таблицы жалоб; даты движения жалобы — по словам события. Возвращение ДЕЛА из вышестоящего суда
// (backDown) — не возврат жалобы (returned); итог обжалования (upResult) — не результат изучения жалобы (result)
function complaintOfCard(c) {
  const dOf = v => { const m = String(v || '').match(RE_DATE); return m ? isoOf(m[1]) : ''; };
  const mv = c.moves.map(r => ({ t: norm(`${r[c.mv.t] || ''} ${c.mv.r >= 0 ? r[c.mv.r] || '' : ''}`).toLowerCase(), d: dOf(r[c.mv.d]) })).filter(m => m.d);
  const when = re => (mv.find(m => re.test(m.t)) || {}).d || '', last = re => (mv.filter(m => re.test(m.t)).pop() || {}).d || '';
  const date = when(/регистрац|поступил|поступлени/) || mv.map(m => m.d).sort()[0] || ''; if (!date) return null;
  const DOWN = /(?:возвращен|возврат)\S* из /, sentUp = last(/направлен\S* .*вышестоящ/), back = last(DOWN), tm = String(c.f.upTime || '').match(RE_TIME);
  // «Заявитель» — процессуальное положение («ИСТЕЦ», «ОСУЖДЕННЫЙ», «ИСТЕЦ, ОТВЕТЧИК») или имя; инициалы и кавычки — признак имени
  const who = String(c.f.who || ''), role = !!who && who.length < 80 && !/[А-ЯЁ]\.\s*[А-ЯЁ]\.|["«»]/.test(who) && who.split(/[,;]\s*/).every(x => ROLE_RE.test(x) || CMP_ROLE_MORE.test(x));
  const ret = mv.find(m => !DOWN.test(m.t) && /возвращ|возврат/.test(m.t) && /жалоб|представлени|заявител/.test(m.t));
  return { card: true, date, kind: norm(String(c.f.kind || '').replace(/\([^)]*\)/g, ' ')), by: role ? '' : who, status: role ? who : '', result: '',
    noMotion: when(/без движени/), fixDue: dOf(c.f.fixDue), fixed: '', sentUp, decided: '', returned: ret ? ret.d : '', toStudy: '', withCase: '',
    upCourt: c.f.upCourt || '', upDate: dOf(c.f.upDate), upTime: tm ? tm[0] : '', upDecided: dOf(c.f.upDecided), upResult: String(c.f.upResult || '').slice(0, 300), backDown: back >= sentUp ? back : '' };
}
// строки таблиц жалоб среди всех <tr> страницы: { list, idx, cards } — idx нужен parseCaseCard, чтобы не брать стороны из таблицы жалоб;
// cards (v3.39) — строки карточек: «Дата рассмотрения жалобы» — не заседание этого суда
function complaintRows(rows) {
  const list = [], idx = new Set(), cards = new Set(); let col = null, card = null;
  const closeCard = () => { const x = card && complaintOfCard(card); if (x) list.push(x); card = null; };
  (rows || []).forEach((cells, ri) => {
    const own = () => { idx.add(ri); cards.add(ri); };
    if (cells.length === 1 && CMP_CARD_HEAD.test(cells[0])) { closeCard(); col = null; card = { f: {}, moves: [], mv: { t: 0, d: 1, r: 2, len: 0 } }; own(); return; }
    if (card) {
      if (cells.length === 1) { if (/движение (?:жалобы|представления)/i.test(cells[0])) { own(); return; } closeCard(); }
      else if (cells.length === 2) { const f = CMP_CARD_FIELDS.find(([, re]) => re.test(cells[0])); if (f && card.f[f[0]] === undefined) { card.f[f[0]] = norm(decodeEntities(cells[1])); own(); } return; }
      else {
        const h = cells.map(x => x.toLowerCase()), f = re => h.findIndex(x => re.test(x));
        if (f(/^(?:событие|наименование события)/) >= 0 && f(/^дата(?! размещ)/) >= 0) { card.mv = { t: f(/^(?:событие|наименование события)/), d: f(/^дата(?! размещ)/), r: f(/^результат/), len: cells.length }; own(); return; }
        if (card.mv.len === cells.length && (RE_DATE.test(cells[card.mv.d] || '') || !cells[card.mv.d])) { card.moves.push(cells); own(); return; }
        closeCard();
      }
    }
    const h = complaintHeadCols(cells); if (h) { col = h; idx.add(ri); return; }
    if (!col) return;
    const dm = String(cells[col.date] || '').match(RE_DATE);
    // строка без даты поступления в своём столбце — таблица жалоб кончилась (пустые строки-прокладки пропускаются)
    if (!dm) { if (cells.some(x => /[А-Яа-яA-Za-z]{3,}/.test(x))) col = null; return; }
    idx.add(ri);
    const g = k => col[k] === undefined ? '' : norm(decodeEntities(cells[col[k]] || ''));
    const dOf = k => { const x = g(k).match(RE_DATE); return x ? isoOf(x[1]) : ''; };
    list.push({ date: isoOf(dm[1]), kind: g('kind'), by: g('by'), status: g('status'), result: g('result'), noMotion: dOf('noMotion'), fixDue: dOf('fixDue'),
      fixed: dOf('fixed'), sentUp: dOf('sentUp'), decided: dOf('decided'), returned: dOf('returned'), toStudy: dOf('toStudy'), withCase: g('withCase') });
  });
  closeCard();
  // v3.39: карточка — отдельная жалоба и тогда, когда в тот же день такую же подало другое лицо той же роли (имён на карточке нет)
  const nth = {}; for (const x of list) if (x.card) { const k = [x.date, x.kind, x.by, x.status].join('|'); nth[k] = (nth[k] || 0) + 1; x.nth = nth[k]; }
  const seen = new Set();
  return { list: list.filter(x => { const k = x.date + '|' + x.kind + '|' + x.by + (x.card ? '|' + x.status + '|' + x.nth : ''); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 20), idx, cards };
}
function parseComplaints(html) { return complaintRows(rowsOf(html)).list; }
// инстанция жалобы: по виду жалобы («Кассационная жалоба», «Частная жалоба» — апелляция), иначе по инстанции страницы
function cmpInstOf(x, stage) {
  const t = [x.kind, x.status, x.result].join(' ').toLowerCase();
  if (/надзорн/.test(t)) return 'Надзор'; if (/кассацион/.test(t)) return 'Кассация'; if (/апелляцион|частн\S* жалоб/.test(t)) return 'Апелляция';
  return /кассац/i.test(stage || '') ? 'Кассация' : /апелляц/i.test(stage || '') ? 'Апелляция' : /надзор/i.test(stage || '') ? 'Надзор' : '';
}
// событие complaint: ключ — дата, инстанция, кто подал и вид жалобы (v3.22; один и тот же факт с двух страниц сводится на сервере по
// externalId; состояния — без движения, срок, результат — в ключ не входят: их изменение обновляет ту же запись);
// заголовок несёт состояние (без движения, срок устранения, результат) — изменение состояния обновляет запись в программе
function buildComplaintEvents(list, ctx) {
  const key = ctx.uid || ctx.courtNo || ctx.number || ctx.url || '';
  const ru = iso => iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '';
  const ev = [];
  for (const x of list || []) {
    if (!x || !x.date) continue;
    const inst = cmpInstOf(x, ctx.stage);
    const kind = cmpKindOf(x, inst);
    const tail = cmpTail(x);
    const title = `Подана ${kind} ${ru(x.date)}${x.by ? ' — ' + x.by : x.card && x.status ? ' — ' + x.status.toLowerCase() : ''}${tail.length ? ' · ' + tail.join(' · ') : ''}`;
    const raw = { st: ctx.stage || '', inst, kind: x.kind || '', by: x.by || '', status: x.status || '', result: x.result || '', noMotion: x.noMotion || '', fixDue: x.fixDue || '',
      fixed: x.fixed || '', sentUp: x.sentUp || '', decided: x.decided || '', returned: x.returned || '', url: ctx.url || '', keyVer: CMP_KEY_VER };
    // v3.39: сведения карточки — только заполненные; у записи из таблицы raw прежний
    if (x.card) { raw.card = true; for (const k of CMP_UP_KEYS) if (x[k]) raw[k] = x[k]; }
    ev.push({ externalId: `cmp:${key}:${h8(x.date + '|' + inst + '|' + norm(x.by || (x.card ? 'роль: ' + x.status : '')).toLowerCase() + cmpKindKey(x) + (x.nth > 1 ? '|' + x.nth : ''))}`, title, date: x.date, eventType: 'complaint',
      courtNo: ctx.courtNo || '', caseUid: ctx.uid || '', judge: '', source: 'Коллектор судов', crmNumber: ctx.number || '', court: ctx.court || '', raw: JSON.stringify(raw) });
  }
  return ev;
}

// v3.23: поколение ключа события жалобы (в raw.keyVer): 2 — ключ с видом жалобы (3.22+); записи без отметки — прежнее поколение
const CMP_KEY_VER = 2;
// v3.39: что карточка первой инстанции сообщает о вышестоящем суде
const CMP_UP_KEYS = ['upCourt', 'upDate', 'upTime', 'upDecided', 'upResult', 'backDown'];
// v3.22: часть ключа события — нормализованный вид жалобы со страницы («|частная жалоба»); без вида — пусто (ключ 3.21 сохраняется)
function cmpKindKey(x) {
  const k = norm(String(x && x.kind || '')).toLowerCase();
  return k ? '|' + k : '';
}
// v3.21: вид жалобы словами и хвост состояния — общие для заголовка события (с именем) и дайджеста (без имени)
function cmpKindOf(x, inst) {
  return x.kind ? x.kind.toLowerCase() : inst === 'Кассация' ? 'кассационная жалоба' : inst === 'Апелляция' ? 'апелляционная жалоба' : inst === 'Надзор' ? 'надзорная жалоба' : 'жалоба';
}
function cmpTail(x) {
  const ru = iso => iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '';
  return [x.noMotion ? 'оставлена без движения ' + ru(x.noMotion) + (x.fixDue ? ', срок устранения до ' + ru(x.fixDue) : '') : (x.fixDue ? 'срок устранения недостатков до ' + ru(x.fixDue) : ''),
    x.fixed ? 'исправленная жалоба ' + ru(x.fixed) : '', x.result || '', x.decided ? 'определение ' + ru(x.decided) : '', x.sentUp ? 'дело направлено в вышестоящий суд ' + ru(x.sentUp) : '',
    x.returned ? 'возвращена ' + ru(x.returned) : '',
    // v3.39: рассмотрение в вышестоящем суде
    x.upDecided || x.upResult ? 'рассмотрена' + (x.upDecided ? ' ' + ru(x.upDecided) : '') + (x.upResult ? ': ' + x.upResult : '') : x.upDate ? 'рассмотрение в вышестоящем суде ' + ru(x.upDate) + (x.upTime ? ' в ' + x.upTime : '') : '',
    x.backDown ? 'дело снова в первой инстанции ' + ru(x.backDown) : ''].filter(Boolean);
}
// v3.21: состояние жалобы одной строкой — для слепка (изменилось ли с прошлого сбора)
function cmpStateOf(raw) {
  return [raw.noMotion, raw.fixDue, raw.fixed, raw.result, raw.decided, raw.sentUp, raw.returned].concat(raw.card ? CMP_UP_KEYS.map(k => raw[k]) : []).map(v => String(v || '')).join('|');
}
// v3.21: строка жалобы для дайджеста Telegram — без имени подавшего (только статус заявителя: «истец», «ответчик»)
function cmpDigestText(e) {
  const raw = safeJson(e.raw);
  const ru = iso => iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}` : '';
  const tail = cmpTail(raw);
  return `подана ${cmpKindOf(raw, raw.inst || '')} ${ru(e.date)}${raw.status ? ' (' + String(raw.status).toLowerCase() + ')' : ''}${tail.length ? ' · ' + tail.join(' · ') : ''}`;
}

// Универсальный разбор карточки дела: заседания, публикации актов, судья
// v3.31: столбцы таблицы заседаний портала судов Москвы по строке заголовков («Дата и время», «Зал», «Стадия», «Результат»)
function mosHearingCols(cells) {
  const h = cells.map(x => String(x || '').toLowerCase().trim());
  const f = re => h.findIndex(x => re.test(x));
  const col = { date: f(/^дата и время/), room: f(/^зал/), stage: f(/^стадия/), result: f(/^результат/), kind: f(/^тип судебного/) };
  return col.date >= 0 && col.room >= 0 && (col.stage >= 0 || col.result >= 0) ? col : null;
}
// v3.53: столбцы таблицы движения ГАС «Правосудие» по строке заголовков — на обоих видах сайта
function gasFlowCols(cells) {
  const f = re => cells.findIndex(x => re.test(String(x || '').trim()));
  const col = { len: cells.length, name: f(/^наименование события$/i), date: f(/^дата(?: события)?$/i), time: f(/^время/i), room: f(/^(место проведения|зал)/i), result: f(/^результат/i) };
  return cells.length > 2 && col.name >= 0 && col.date >= 0 ? col : null;
}
function parseCasePage(html) {
  const out = { hearings: [], acts: [], judge: '' };
  let mos = null, gas = null;
  const rows = rowsOf(html), cards = complaintRows(rows).cards;
  for (const [ri, cells] of rows.entries()) {
    // v3.39: строки карточки жалобы — не заседания и не акты этого суда
    if (cards.has(ri)) continue;
    const joined = cells.join(' | ');
    // v3.31: таблица заседаний Москвы — строки до первой строки без даты в столбце «Дата и время»
    const mh = mosHearingCols(cells); if (mh) { mos = mh; continue; }
    if (mos) {
      const g = k => mos[k] >= 0 ? norm(cells[mos[k]] || '') : '';
      const dm = g('date').match(RE_DATE);
      if (dm) {
        const tm = g('date').match(RE_TIME), stage = g('stage'), kind = g('kind');
        const label = (stage && !/^судебное заседание$/i.test(stage) ? stage : 'Судебное заседание') + (kind && !/^(судебное )?заседание$/i.test(kind) ? ' (' + kind + ')' : '');
        out.hearings.push({ date: dm[1], time: tm ? tm[0] : '', room: g('room'), label: label.slice(0, 120), result: g('result').slice(0, 160) });
        continue;
      }
      mos = null;
    }
    if (!out.judge && /^судья/i.test(cells[0] || '') && !/первой инстанции|нижестоящ/i.test(cells[0]) && cells[1]) out.judge = cells[1];
    // v3.53: столбцы таблицы движения — до первой строки другой ширины или без даты в своём столбце
    const gh = gasFlowCols(cells); if (gh) { gas = gh; continue; }
    if (gas && (cells.length !== gas.len || !RE_DATE.test(cells[gas.date] || ''))) gas = null;
    const dm = gas ? cells[gas.date].match(RE_DATE) : joined.match(RE_DATE);
    if (!dm) continue;
    const date = dm[1];
    const label = (gas ? norm(cells[gas.name] || '') : cells[0] || '').slice(0, 120);
    const tm = gas ? (cells[gas.time] || '').match(RE_TIME) : joined.match(RE_TIME);
    if (/^(дата рассмотрения|начало течения|срок рассмотрения)/i.test(label)) continue;
    if (isHearingLabel(label)) { // v3.8: «Решение вопроса о принятии иска…» и подобное — не заседание
      const iDate = cells.findIndex(x => RE_DATE.test(x));
      let room = '', result = '';
      for (const cell of gas ? [cells[gas.room] || ''] : cells.slice(iDate + 1)) {
        const t = cell.trim();
        if (!t) continue;
        if (!room && /^\d{1,4}$/.test(t)) { room = t; continue; }
        if (!room && /^(судебн\S*\s+)?зал\S*|^каб(инет|\.)?\s|^кабинет|^зал\s|^помещени/i.test(t) && t.length <= 40) { room = /\d/.test(t) ? t.replace(/^судебн\S*\s+/i, '').replace(/^зал\S*\s*№?\s*/i, 'зал ').replace(/^каб\S*\s*№?\s*/i, 'каб. ').trim() : t; continue; } // v3.11: «Судебный зал №7», «кабинет судьи» — это место, не итог
        if (RE_DATE.test(t) && t.length <= 12) continue;      // «дата размещения»
        if (RE_TIME.test(t) && t.length <= 6) continue;       // отдельная ячейка времени
        if (!result && /[А-Яа-яA-Za-z]{3}/.test(t)) { result = t.slice(0, 160); }
      }
      if (gas) { if (!room) room = norm(cells[gas.room] || '').slice(0, 60); result = norm(cells[gas.result] || '').slice(0, 160); }
      const time = tm ? tm[0] : '';
      if (!gas || !out.hearings.some(h => h.date === date && h.time === time && h.label === label && h.room === room && h.result === result)) out.hearings.push({ date, time, room, label, result });
    } else if (RE_ACT_KIND.test(joined) && RE_ACT_PUB.test(joined)) {
      out.acts.push({ date, label: label || 'Судебный акт' });
    }
  }
  return out;
}

// Cобытия для сервера из разобранной страницы
function buildEvents(page, ctx) {
  // ctx: { number, uid, courtNo, stage, url, today, sinceDays }
  const today = ctx.today || todayISO();
  const since = shiftISO(today, -(ctx.sinceDays || 45));
  const no = ctx.courtNo || '';
  const ev = [];
  const push = (kind, dateISO, time, title, rawLine) => ev.push({
    externalId: `sud|${no || ctx.number || ctx.url}|${dateISO}|${time || '-'}|${kind}`,
    title, date: dateISO, eventType: kind === 'h' ? 'hearing' : 'notice',
    courtNo: no, caseUid: ctx.uid || '', judge: ctx.judge || '', source: 'Коллектор судов', crmNumber: ctx.number || '', court: ctx.court || '',
    raw: `${ctx.number ? ctx.number + ' · ' : ''}${ctx.stage || ''}\n${ctx.url}\n${rawLine}`.trim()
  });
  for (const h of page.hearings) {
    const dISO = isoOf(h.date);
    if (!dISO) continue;
    const rawLine = [h.label, h.date, h.time, h.room && ('зал ' + h.room), h.result].filter(Boolean).join(' | ');
    if (dISO >= today) {
      push('h', dISO, h.time,
        `Судебное заседание ${h.date}${h.time ? ' в ' + h.time : ''}${h.room ? ', зал ' + h.room : ''}${h.result ? ' — ' + h.result : ''}`,
        rawLine);
    } else if (dISO >= since && (h.result || ctx.allPast)) { // v3.9: allPast — вся история заседаний (карточка по кнопке), без ограничения давности и с пустым результатом
      push('h', dISO, h.time, `${h.label || 'Заседание'} ${h.date}${h.result ? ': ' + h.result : ''}`, rawLine);
    }
  }
  for (const a of page.acts) {
    const dISO = isoOf(a.date);
    if (dISO && dISO >= since) push('act', dISO, '', `Опубликован судебный акт: ${a.label} (${a.date})`, `${a.label} | ${a.date}`);
  }
  return ev;
}

// v3.37 (Су3): какие будущие заседания ссылки сейчас на сайте суда. Ключ — дело и инстанция (сервер хранит один список на ссылку и
// заменяет его новым); ids — ключи событий hearing, at — время чтения страницы. Заседание, которого в свежем списке нет, программа
// считает снятым с сайта (перенос, отмена) и не держит его дату рядом с новой
function hearListEvent(ids, ctx, today) {
  // проверка ChatGPT 09.12.2026 (П10): список длиннее 100 обрезается с признаком more — программа по нему даты не снимает
  const all = ids || [], list = all.slice(0, 100), more = all.length > 100;
  return { externalId: `hl|${ctx.courtNo || ctx.number || ctx.url}|${ctx.stage || ''}`, title: `Заседания на сайте суда${ctx.stage ? ' (' + ctx.stage + ')' : ''}: будущих ${list.length}`,
    date: today, eventType: 'hearlist', courtNo: ctx.courtNo || '', caseUid: ctx.uid || '', source: 'Коллектор судов', crmNumber: ctx.number || '', court: ctx.court || '',
    raw: JSON.stringify({ at: new Date().toISOString(), today, ids: list, ...(more ? { more: true } : {}), st: ctx.stage || '', url: ctx.url || '' }) };
}

// ── v3.4: слепок прошлого прогона и точные изменения ─────────────────
// Слепок: { at, items: { externalId: { d: дата, t: заголовок, r: результат, k: тип, c: courtNo, s: состояние жалобы (v3.21, только у complaint) } } }
function snapshotOf(events, at, src) {
  const items = {};
  for (const e of events) {
    const raw = safeJson(e.raw);
    const it = { d: e.date, t: String(e.title || '').slice(0, 160), r: String(raw.result || '').slice(0, 160), k: e.eventType, c: e.courtNo || '' };
    if (e.eventType === 'acttext' && raw.base) it.b = 1;
    if (e.eventType === 'complaint') { it.s = cmpStateOf(raw); it.x = String(e.raw || '').slice(0, 4000); }
    if (src && src.get(e.externalId)) it.u = src.get(e.externalId); // v3.41: ссылка — чтобы известное о деле перешло в недельный слепок
    items[e.externalId] = it;
  }
  return { at: at || new Date().toISOString(), items };
}
// Изменения: перенесённые заседания (у того же дела прежнее будущее заседание исчезло, появилось новое),
// новые результаты (результат появился или изменился), новые акты, новые заседания и строки движения
function diffEvents(prev, events, todayISO) {
  const out = { moved: [], results: [], acts: [], newHearings: [], newFlow: [], complaints: [] };
  const old = (prev && prev.items) || {}; if (!Object.keys(old).length) return out;
  const today = todayISO || new Date().toISOString().slice(0, 10);
  const cur = snapshotOf(events, '').items;
  const byCaseNewFuture = {}, byCaseGoneFuture = {};
  // v3.39: движение и карточки жалоб прежде не читались — вся история дела пришла бы «изменениями»; новое — не старше 30 дней
  const since = new Date(Date.parse(today + 'T00:00:00Z') - 30 * 86400000).toISOString().slice(0, 10);
  const cmpFresh = e => { const r = safeJson(e.x); return !r.card || [e.d, r.noMotion, r.sentUp, r.returned, r.upDate, r.upDecided, r.backDown].some(x => x && x >= since); };
  for (const [id, e] of Object.entries(cur)) {
    const o = old[id];
    if (!o) {
      if (e.k === 'hearing' && e.d >= today) (byCaseNewFuture[e.c] = byCaseNewFuture[e.c] || []).push(e);
      else if (e.k === 'notice' || (e.k === 'acttext' && !e.b)) out.acts.push(e);
      else if (e.k === 'caseflow') { out.newFlow.push(e); if (e.r && e.d >= since) out.results.push(e); }
      else if (e.k === 'complaint' && cmpFresh(e)) out.complaints.push({ ...e, chg: false });
      continue;
    }
    // v3.21: жалоба с изменившимся состоянием; слепок прежней версии без поля s — изменение не выдумывается
    if (e.k === 'complaint') { if (o.s !== undefined && e.s !== o.s) out.complaints.push({ ...e, chg: true }); continue; }
    if (e.r && e.r !== o.r) out.results.push(e);
  }
  for (const [id, o] of Object.entries(old)) if (!cur[id] && o.k === 'hearing' && o.d >= today) (byCaseGoneFuture[o.c] = byCaseGoneFuture[o.c] || []).push(o);
  for (const c of Object.keys(byCaseNewFuture)) {
    const gone = (byCaseGoneFuture[c] || []).sort((a, b) => a.d.localeCompare(b.d)), fresh = byCaseNewFuture[c].sort((a, b) => a.d.localeCompare(b.d));
    fresh.forEach((n, i) => { if (gone[i]) out.moved.push({ c, from: gone[i].d, to: n.d, t: n.t }); else out.newHearings.push(n); });
  }
  return out;
}
function changesText(diff) {
  const ru = iso => iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}` : '';
  const lines = [];
  diff.moved.slice(0, 10).forEach(m => lines.push(`• перенесено: № ${m.c} ${ru(m.from)} → ${ru(m.to)}`));
  diff.newHearings.slice(0, 10).forEach(e => lines.push(`• назначено: № ${e.c} ${ru(e.d)} — ${e.t}`));
  diff.results.slice(0, 10).forEach(e => lines.push(`• результат: № ${e.c} ${ru(e.d)} ${e.t} → ${e.r}`));
  diff.acts.slice(0, 10).forEach(e => lines.push(`• акт: № ${e.c} ${ru(e.d)} — ${e.t}`));
  // v3.21: жалобы — без имён (текст из raw, не из заголовка)
  (diff.complaints || []).slice(0, 10).forEach(e => lines.push(`• жалоба${e.chg ? ' (изменение)' : ''}: № ${e.c} — ${cmpDigestText({ date: e.d, raw: e.x })}`));
  return lines;
}
const diffCount = d => d ? d.moved.length + d.newHearings.length + d.results.length + d.acts.length + (d.complaints || []).length : 0;

// ── v3.5: КАД Арбитр через открытое API СУДиДЕЛО ─────────────────────
// Записи их справочников — SectionRecordDto: { id, name, attributes:[{code, name, stringValue, dateValue, …}] }.
// Коды атрибутов не документированы, поэтому дело ищется по совпадению номера/ссылки в любом строковом атрибуте.
const sdNorm = v => String(v || '').replace(/\s/g, '').toLowerCase();
function sdCfg(cfg) {
  const key = (cfg && cfg.sudodeloApiKey) || process.env.SUDODELO_API_KEY || '';
  if (!key) return null;
  return { key, url: ((cfg && cfg.sudodeloApiUrl) || process.env.SUDODELO_API_URL || 'https://api-sudodelo.torkndgov.ru').replace(/\/+$/, ''),
    autocreate: String((cfg && cfg.sudodeloAutocreate) ?? process.env.SUDODELO_AUTOCREATE ?? '1') !== '0' };
}
async function sdGet(sd, path, params, timeoutMs) {
  const u = new URL(sd.url + path); u.searchParams.set('apiKey', sd.key);
  for (const [k, v] of Object.entries(params || {})) u.searchParams.set(k, String(v));
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), timeoutMs || 25000);
  try { const r = await fetch(u, { signal: ctrl.signal, headers: { accept: 'application/json' } }); if (!r.ok) throw new Error(`СУДиДЕЛО: HTTP ${r.status} ${path}`); return await r.json(); }
  finally { clearTimeout(timer); }
}
async function sdPost(sd, path, body, timeoutMs) {
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), timeoutMs || 25000);
  try { const r = await fetch(sd.url + path, { method: 'POST', signal: ctrl.signal, headers: { 'Content-Type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) });
    const t = await r.text(); if (!r.ok) throw new Error(`СУДиДЕЛО: HTTP ${r.status} ${path} ${t.slice(0, 120)}`); return t; }
  finally { clearTimeout(timer); }
}
// строковые значения записи справочника — для поиска дела по номеру или ссылке
function sdStrings(rec) { const out = [rec.name || '']; for (const a of (rec.attributes || [])) if (a && a.stringValue) out.push(a.stringValue); return out; }
function sdFindCase(records, courtNo, url) {
  const n = sdNorm(courtNo), u = sdNorm(url);
  for (const r of records || []) { const vals = sdStrings(r).map(sdNorm); if ((n && vals.includes(n)) || (u && vals.includes(u))) return r; }
  return null;
}
async function sdListCases(sd, timeoutMs) { // все дела аккаунта (постранично)
  const out = [];
  for (let page = 1; page <= 20; page++) {
    const j = await sdGet(sd, '/api/CourtCases', { numberPage: page, pageSize: 1000 }, timeoutMs);
    const items = Array.isArray(j && j.items) ? j.items : []; out.push(...items);
    if (items.length < 1000) break;
  }
  return out;
}
// «График событий» СУДиДЕЛО → заседания в формате parseCasePage (дата ДД.ММ.ГГГГ, время, зал, результат)
function sdScheduleToHearings(sch) {
  const out = [];
  for (const it of (sch && Array.isArray(sch.items) ? sch.items : [])) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(String(it.start || ''));
    if (!m) continue;
    const time = m[4] !== undefined && !(m[4] === '00' && m[5] === '00') ? `${m[4]}:${m[5]}` : '';
    const title = String(it.title || ''); const room = (title.match(/(?:зал|каб\.?)\s*№?\s*([0-9]{1,4}[а-я]?)/i) || [])[1] || '';
    out.push({ date: `${m[3]}.${m[2]}.${m[1]}`, time, room, label: (it.stageName ? it.stageName + ': ' : '') + (title || 'Судебное заседание'), result: String(it.comment || '').slice(0, 160) });
  }
  return out;
}
// «Движение дела» СУДиДЕЛО — HTML-таблица без заголовка секции: добавляем его, чтобы parseFlow нашёл таблицу
function sdProgressToFlow(prog) {
  const html = prog && prog.htmlTable ? String(prog.htmlTable) : '';
  if (!html) return [];
  return parseFlow('<div>ДВИЖЕНИЕ ДЕЛА</div>' + html);
}
// одна арбитражная ссылка: найти/завести дело, забрать график и движение, вернуть события
async function sdCollectLink(sd, c, l, cfg, logf, cache) {
  if (!cache.cases) { cache.cases = await sdListCases(sd, cfg.timeoutMs); logf(`СУДиДЕЛО: дел в аккаунте ${cache.cases.length}`); }
  const courtNo = l.courtNo || c.courtNo || '';
  let rec = sdFindCase(cache.cases, courtNo, l.url);
  if (!rec) {
    if (!sd.autocreate) { logf(`— ${c.number}: в СУДиДЕЛО дела нет, автосоздание выключено (SUDODELO_AUTOCREATE=0)`); return { events: [], created: false, missing: true }; }
    const court = /kad\.arbitr\.ru/i.test(l.url) ? 'Арбитражный суд' : 'Суд';
    await sdPost(sd, '/api/CourtCases', { apiKey: sd.key, courtCase: { numberCase: c.number || courtNo, numberCaseInCourt: courtNo, numberCaseUID: c.uid || '', urlLinkCase: l.url, nameCourt: court }, client: { nameCompany: '—', fio: '—', email: '' } }, cfg.timeoutMs);
    logf(`＋ ${c.number} (${l.stage}): дело заведено в СУДиДЕЛО по ссылке КАД — данные появятся после их обновления (следующий сбор)`);
    cache.cases = null; // перечитать список при следующем деле
    return { events: [], created: true };
  }
  const [sch, prog] = await Promise.all([
    sdGet(sd, `/api/CourtCases/${rec.id}/event-schedule`, {}, cfg.timeoutMs).catch(e => { logf(`   график событий: ${errText(e)}`); return null; }),
    sdGet(sd, `/api/CourtCases/${rec.id}/progress`, {}, cfg.timeoutMs).catch(e => { logf(`   движение дела: ${errText(e)}`); return null; })
  ]);
  const page = { hearings: sdScheduleToHearings(sch), acts: [], judge: '' };
  const flow = sdProgressToFlow(prog);
  const ctx = { number: c.number, uid: c.uid || '', courtNo, stage: l.stage, url: l.url, sinceDays: Number(cfg.sinceDays) || 45, judge: '' };
  const events = [...buildEvents(page, ctx), ...buildFlowEvents(flow, ctx)];
  return { events, hearings: page.hearings.length, flow: flow.length, created: false };
}

// ── сеть ─────────────────────────────────────────────────────────────
const BLOCK_RE = /captcha|доступ ограничен|запрос(ы)? с вашего ip|ваш ip:|attention required|ddos/i;
// v3.31: признак блокировки — в том, что видит человек: код страниц (useRecaptcha, ключ капчи в <script>) блокировкой не считается
const visibleHtml = t => String(t || '').replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
const pageBlocked = t => BLOCK_RE.test(visibleHtml(String(t || '').slice(0, 200000)).slice(0, 6000));
function errText(e) {
  if (!e) return 'ошибка';
  if (e.name === 'AbortError') return 'нет ответа (таймаут)';
  const c = e.cause || {};
  const code = c.code || c.errno || '';
  const msg = c.message || e.message || 'ошибка';
  return code ? `${msg} [${code}]` : msg;
}
// Повторная попытка по http://, если https не открылся (частая беда судов)
async function fetchPageSmart(url, timeoutMs, logf) {
  try { return await fetchPage(url, timeoutMs); }
  catch (e) {
    // v3.19: отказ по правилу (чужой сайт, внутренний адрес, размер) — без повтора по http
    if (e && e.final) throw e;
    if (/^https:\/\//i.test(url)) {
      const alt = 'http://' + url.slice(8);
      if (logf) logf(`   повтор по http: ${alt}`);
      return await fetchPage(alt, timeoutMs);
    }
    throw e;
  }
}
// v3.39: сервер суда перегружен: код 502–504 или страница с таким текстом и кодом 200 (короткая: в карточке дела этих слов не ищем)
// v3.55: раздел дел отключён, а страница сайта целая: слова сайта есть, ни таблиц, ни ссылок на дела нет
const DOWN_RE = /Информация\s+временно\s+недоступна/i;
const DOWN_HEAD = /СУДЕБНОЕ\s+ДЕЛОПРОИЗВОДСТВО\s*Информация\s+временно\s+недоступна/i;
const courtDown = p => !!p && p.status < 400 && DOWN_RE.test(String(p.text || '')) && (h => (x => DOWN_HEAD.test(x) || (DOWN_RE.test(x) && !/<table\b|name_op=case\b/i.test(h)))(stripTags(h).replace(/&nbsp;/g, ' ')))(visibleHtml(p.text));
const DOWN_TXT = 'сайт суда временно не отдаёт сведения о делах — повторите позже';
// v3.62: Ульяновский областной суд 30.12.2026 — страница с кодом 200, вместо результатов — текст запроса к базе «QUERY: select …» и сбой по времени
const COURT_DB = /={20,}(?:\s|<[^>]*>)*QUERY:(?:\s|<[^>]*>)*select\b/i, courtDbErr = p => p.status < 400 && COURT_DB.test(String(p.text || ''));
const courtBusy = p => { if (!p) return false; if ([502, 503, 504].includes(p.status) || courtDown(p) || courtDbErr(p)) return true; if (p.status >= 400 || String(p.text || '').length > 20000) return false;
  return /(?:ошибка|error|http)\s*:?\s*50[234](?!\d)|50[234]\s+(?:service|bad gateway|gateway)|временно (?:недоступ|не доступ)/i.test(stripTags(visibleHtml(p.text)).slice(0, 2000)); };
// v3.4: один повтор после паузы при сетевом сбое (таймаут, обрыв) — сайты судов часто отвечают со второго раза; v3.39: и при 503
async function fetchPageRetry(url, timeoutMs, logf, pauseMs) {
  try { const p = await fetchPageSmart(url, timeoutMs, logf); if (!courtBusy(p)) return p; if (logf) logf('   сайт суда временно не отвечает — повтор'); await sleep(pauseMs || 4000); try { return await fetchPageSmart(url, timeoutMs, logf); } catch (e) { return p; } }
  catch (e) { if (e && e.final) throw e; if (logf) logf(`   повтор через ${Math.round((pauseMs || 4000) / 1000)} с: ${errText(e)}`); await sleep(pauseMs || 4000); return await fetchPageSmart(url, timeoutMs, logf); }
}
const hostOf = url => { try { return new URL(url).hostname.toLowerCase(); } catch (e) { return ''; } };
// v3.6: есть ли на странице номер дела (сравнение без пробелов и регистра; «2-1500/2026» найдётся и в «№ 2-1500/2026 ~ М-700/2026»)
// v3.17: номер сравнивается без различий в написании тире и пробелов; числовые сущности HTML раскрываются; «№» не мешает
const normCaseNo = x => String(x || '').replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d)).replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCharCode(parseInt(h, 16)))
  .replace(/&nbsp;/g, ' ').replace(/[\u2010-\u2015\u2212\u00ad]/g, '-').replace(/№/g, '').replace(/\s/g, '').toLowerCase();
function pageHasNumber(html, courtNo) {
  const n = normCaseNo(courtNo); if (!n) return true;
  // v3.37 (Су1): номер целиком — перед ним не цифра, после него не цифра; пробелы внутри номера допускаются, как и прежде
  const t = String(html || '').replace(/<[^>]+>/g, ' ').replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d)).replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&nbsp;/g, ' ').replace(/[\u2010-\u2015\u2212\u00ad]/g, '-').replace(/№/g, ' ').toLowerCase();
  const pre = PSK_NO.test(n) ? '0*' : '', m3 = pre ? n.replace(/^0+(?=\d)/, '').replace(/-0+(?=\d)/, '-') : n;
  return new RegExp('(?<!\\d)' + pre + [...m3].map(ch => ch.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&')).map((x, i) => (pre && m3[i] === '-' ? x + '\\s*0*' : x)).join('\\s*') + '(?!\\d)').test(t);
}
// v3.17: что за страница пришла (заголовок, размер, адрес после переадресаций) — чтобы по сообщению было видно, что отдал сайт суда
function pageBrief(r) {
  const t = String((r && r.text) || ''), m = t.match(/<title>([^<]{1,120})<\/title>/i), title = m ? m[1].replace(/\s+/g, ' ').trim() : 'без заголовка';
  let host = ''; try { host = new URL(r.url).hostname; } catch (e) { /* штатно: адрес неизвестен */ }
  return '«' + title + '», ' + t.length + ' знаков' + (host ? ', ' + host : '');
}
// v3.17: номера дел на странице (2-2586/2026, 2а-15/2026, 12-1311/2026, М-2190/2026) — чтобы сказать, на какое дело ведёт ссылка
function pageCaseNumbers(html) {
  const t = String(html || '').replace(/<[^>]+>/g, ' ').replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d)).replace(/[\u2010-\u2015\u2212]/g, '-');
  // v3.20: и номера с буквами — 8Г-31317/2026 (кассация), 33а-512/2026, А11-1234/2026 (арбитраж)
  const out = []; const re = /(?:^|[^0-9А-Яа-яA-Za-z])((?:[АA]\d{2}|\d{1,3}[а-яёa-zА-ЯЁA-Z]{0,2}|[МмM])-\d{1,7}(?:\/\d{1,5})?\/\d{4})(?!\d)/g; let m;
  while ((m = re.exec(t)) && out.length < 4) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}
// v3.20 (жалоба 15.10.2026: верная ссылка первой инстанции отвергалась как «другое дело» — в деле стоял номер апелляции): дело на
// странице узнаётся по номеру своей инстанции, иначе по УИД (один на все инстанции), иначе по любому другому номеру дела из программы.
// l — { courtNo } ссылки, c — { uid, numbers, courtNo, courtNoApp, courtNoCass } дела. Ответ: { ok, byUid, byOther, found, known }
function pageHasUid(html, uid) {
  const u = String(uid || '').trim().toUpperCase(); if (!u) return false;
  return String(html || '').replace(/<[^>]+>/g, ' ').toUpperCase().includes(u);
}
function pageMatchesCase(html, l, c) {
  const own = String((l && l.courtNo) || '').trim();
  if (!own || pageHasNumber(html, own)) return { ok: true, byUid: false, byOther: '', found: [] };
  const uid = String((c && c.uid) || '').trim();
  if (uid && pageHasUid(html, uid)) return { ok: true, byUid: true, byOther: '', found: pageCaseNumbers(html) };
  const others = [].concat((c && c.numbers) || [], c ? [c.courtNo, c.courtNoApp, c.courtNoCass] : []).map(x => String(x || '').trim())
    .filter((x, i, a) => x && normCaseNo(x) !== normCaseNo(own) && a.findIndex(y => normCaseNo(y) === normCaseNo(x)) === i);
  const hit = others.find(x => pageHasNumber(html, x));
  if (hit) return { ok: true, byUid: false, byOther: hit, found: pageCaseNumbers(html) };
  return { ok: false, byUid: false, byOther: '', found: pageCaseNumbers(html), known: [own].concat(others) };
}
// v3.46 (аудит 5, К1): домен — сам или его поддомен; точка на конце имени не меняет сайт
const hostIn = (h, d) => { h = String(h || '').toLowerCase().replace(/\.$/, ''); return h === d || h.endsWith('.' + d); };
function hostKind(url) {
  let h = '';
  try { h = new URL(url).hostname; } catch (e) { return 'bad'; }
  if (hostIn(h, 'sudrf.ru')) return 'sudrf';
  if (hostIn(h, 'mos-gorsud.ru') || hostIn(h, 'mos-sud.ru')) return 'mos';
  if (hostIn(h, 'arbitr.ru')) return 'kad';
  if (hostIn(h, 'mirsud.pskov.ru')) return 'pskov';
  if (mspHost(h)) return 'msport';
  return 'other';
}
// v3.46 (O-400): суд Москвы — по адресу страницы портала. Перечень — меню mos-gorsud.ru, сверен 23.12.2026; тот же, что в программе (sync/moscourt.js)
const MOS_COURTS = { babushkinskij: 'Бабушкинский', basmannyj: 'Басманный', butyrskij: 'Бутырский', gagarinskij: 'Гагаринский', golovinskij: 'Головинский', dorogomilovskij: 'Дорогомиловский',
  zamoskvoreckij: 'Замоскворецкий', zelenogradskij: 'Зеленоградский', zyuzinskij: 'Зюзинский', izmajlovskij: 'Измайловский', koptevskij: 'Коптевский', kuzminskij: 'Кузьминский', kuncevskij: 'Кунцевский',
  lefortovskij: 'Лефортовский', lyublinskij: 'Люблинский', meshchanskij: 'Мещанский', nagatinskij: 'Нагатинский', nikulinskij: 'Никулинский', ostankinskij: 'Останкинский', perovskij: 'Перовский',
  preobrazhenskij: 'Преображенский', presnenskij: 'Пресненский', savelovskij: 'Савеловский', simonovskij: 'Симоновский', solncevskij: 'Солнцевский', taganskij: 'Таганский', tverskoj: 'Тверской',
  timiryazevskij: 'Тимирязевский', troickij: 'Троицкий', tushinskij: 'Тушинский', hamovnicheskij: 'Хамовнический', horoshevskij: 'Хорошевский', cheremushkinskij: 'Черемушкинский',
  chertanovskij: 'Чертановский', shcherbinskij: 'Щербинский' };
// суд карточки; по чужому и незнакомому адресу — что прочитано со страницы, обрывок номера дела судом не считается
function mosCard(card, url) {
  let u; try { u = new URL(String(url || '')); } catch (e) { return card; }
  if (!card || !/^https?:$/.test(u.protocol) || !hostIn(u.hostname, 'mos-gorsud.ru')) return card;
  const p = u.pathname.toLowerCase().split('/').filter(Boolean), was = String(card.court || '').trim();
  const court = p[0] === 'mgs' ? 'Московский городской суд' : p[0] === 'rs' && Object.prototype.hasOwnProperty.call(MOS_COURTS, p[1]) ? MOS_COURTS[p[1]] + ' районный суд г. Москвы' : /(^|\s)суд(\s+г\. Москвы)?$/i.test(was) ? was : '';
  const out = Object.assign({}, card); if (court) out.court = court; else delete out.court; return out;
}
// ── v3.65 (O-180): портал мировых судей Псковской области mirsud.pskov.ru ──────────
// Один портал на все участки, код с картинки не спрашивает. Разметка снята с настоящих страниц 31.12.2026: карточка — таблица «подпись: | значение»,
// вложенные таблицы «История состояний», «Слушания по делу», «Участники»; стороны — только в строке списка дел; тексты решений — отдельный раздел, файлы.
// Чего портал не говорит, коллектор не додумывает: иск удовлетворён или отклонён — видно только из текста решения; судебный приказ решением не называется.
const PSK_SITE = 'https://mirsud.pskov.ru/', PSK_NO = /^\d{1,2}[а-я]?-\d{1,6}\/\d{1,5}\/\d{4}$/i;
const PSK_SEC = { decisioncs: 'Гражданское', decisionas: 'КоАП', decisionus: 'Уголовное' }, PSK_ACTS = 5, PSK_CARDS = 4;
const pskTxt = h => norm(decodeEntities(String(h || '').replace(/<[^>]+>/g, ' ')).replace(/\u00a0/g, ' '));
// «07-10-2026» и «07.10.2026» → «07.10.2026»; дата, которой нет, — пусто
function pskDay(v) {
  const m = String(v || '').match(/(?<!\d)(\d{2})[-.](\d{2})[-.](\d{4})(?!\d)/); if (!m) return ''; const y = +m[3], d = new Date(Date.UTC(y, +m[2] - 1, +m[1]));
  return y >= 1995 && y <= new Date().getFullYear() + 2 && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[1] ? `${m[1]}.${m[2]}.${m[3]}` : '';
}
const pskRows = h => [...String(h || '').matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(x => [...x[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(y => pskTxt(y[1])));
const pskSrc = h => String(h || '').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ');
// поля страницы: { подпись: разметка значения }
function pskFields(html) {
  const out = {}; for (const p of pskSrc(html).split(/<td\b[^>]*>\s*<strong>/i).slice(1)) { const m = p.match(/^([^<]{2,60}?):?\s*<\/strong>\s*<\/td>\s*<td\b[^>]*>([\s\S]*)$/i); if (!m) continue; const k = pskTxt(m[1]).toLowerCase(), t = /^\s*<table\b/i.test(m[2]);
    out[k] = m[2].slice(0, (e => (e < 0 ? m[2].length : e))(m[2].search(t ? /<\/table\s*>/i : /<\/td\s*>/i))); }
  return out;
}
const pskPlace = no => (/^\d{1,3}$/.test(no) ? 'Судебный участок № ' + Number(no) + ' Псковской области' : '');
// документ без даты и номера: «Решение от 01.02.2026» → «Решение»
const pskDoc = v => norm(String(v || '').replace(/\s+от\s+\d{2}\.\d{2}\.\d{4}.*$/i, '').replace(/\s*№\s*\S+$/, ''));
// строка истории состояний → строка движения. Итог называется документом, который его закончил
function pskMove(doc, state, date) {
  const d = pskDoc(doc), order = /^судебный приказ/i.test(d), end = /^(заочное решение|решение|дополнительное решение|приговор|судебный приказ|постановление о (назначении административного наказания|прекращении)|определение о прекращении|определение об оставлении .*без рассмотрения)/i.test(d), low = d ? d[0].toLowerCase() + d.slice(1) : '';
  if (/^вступило в силу/i.test(state)) return { title: order ? 'Судебный приказ вступил в законную силу' : 'Вступило в законную силу', date, time: '', result: '', basis: doc };
  if (/^зарегистрировано/i.test(state)) return { title: 'Регистрация дела', date, time: '', result: '', basis: doc };
  // «Обжаловано», «Отменено», «Отменён»: документ здесь — жалоба или определение, а не итог дела
  return { title: d ? state + ' — ' + d : state, date, time: '', result: end && !/^(обжалован|отмен[её]н)/i.test(state) ? (/^(приговор|судебный приказ)/i.test(d) ? 'Вынесен ' : 'Вынесено ') + low : '', basis: doc };
}
const PSK_NAME = /^[А-ЯЁ][а-яё-]+(?:\s+[А-ЯЁ][а-яё-]+)?\s+[А-ЯЁ]\.\s?(?:[А-ЯЁ]\.)?$/;
// несколько человек через запятую — несколько участников; запятая внутри названия организации — нет
const pskNames = v => { const l = String(v || '').split(/,\s*/).map(norm).filter(Boolean); return l.length > 1 && l.every(x => PSK_NAME.test(x)) ? l : [norm(v)].filter(Boolean); };
// карточка дела; страница другая — пустая карточка
function pskCard(html) {
  const f = pskFields(html), v = k => pskTxt(f[k]), page = { hearings: [], acts: [], judge: '' }, flow = [], card = { parties: [] }, no = v('номер дела').replace(/\s+/g, '');
  if (!PSK_NO.test(no) || f['история состояний'] === undefined) return { page, flow, card };
  Object.assign(card, { number: no, uid: ((v('уид').toUpperCase().match(/\d{2}[A-Z]{2}\d{4}-\d{2}-\d{4}-\d{6}-\d{2}/)) || [''])[0], judge: v('судья'), court: pskPlace(v('номер участка мс')), category: v('категория') || v('статья коап') || v('статья ук'), registered: isoOf(pskDay(v('дата регистрации дела') || v('дата регистрации'))) });
  page.judge = card.judge; for (const k of ['uid', 'judge', 'court', 'category', 'registered']) if (!card[k]) delete card[k];
  let last = null, off = false; for (const r of pskRows(f['история состояний'])) {
    const date = r.length === 3 ? pskDay(r[2]) : ''; if (!date || !r[1] || !/^\d{2}\.\d{2}\.\d{4}$/.test(r[2])) continue; const m = pskMove(r[0], r[1], date); flow.push(m);
    if (/^вынесен/i.test(m.result)) { if (!/дополнительн/i.test(m.result)) { last = m; off = false; } } else if (/^отмен[её]н/i.test(r[1])) off = true;
  }
  // дата решения — только у решения: по судебному приказу встал бы срок апелляционной жалобы; решение отменено — даты нет
  if (last && !off && !/приказ/i.test(last.result)) { card.decided = isoOf(last.date); if (/о прекращении/i.test(last.result)) card.result = 'Производство по делу прекращено'; }
  for (const r of pskRows(f['слушания по делу'])) {
    const m = (r[0] || '').match(/^(\d{2}\.\d{2}\.\d{4})(?:\s+(\d{1,2}:\d{2}))?$/), date = m ? pskDay(m[1]) : ''; if (!date) continue; const time = m[2] && m[2] !== '00:00' ? m[2].padStart(5, '0') : '';
    page.hearings.push({ date, time, room: '', label: r[1] || 'Судебное заседание', result: [r[2], r[3]].filter(Boolean).join(' — ') });
  }
  for (const r of pskRows(f['участники'])) if (r.length === 2 && r[0] && r[1] && !/^(категория|вид участника)$/i.test(r[0]) && r[1].length < 400) card.parties.push({ role: r[0], name: r[1] });
  return { page, flow, card };
}
// на второй и следующих страницах ссылка на дело — «…/?pn=1/?pn=1&id=N»; дел нет — таблицы нет, после формы отбора стоит «Ничего не найдено.»
// список дел или текстов: { rows: [{ id, url, c: { подпись столбца: значение } }], head: список узнан, more }
const pskNone = src => /name=["']?catalog_search[\s\S]*<\/form>[\s\S]{0,200}?Ничего не найдено/i.test(src);
function pskList(html, url) {
  const src = pskSrc(html), rows = []; let lost = 0; const th = [...src.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map(x => pskTxt(x[1]).toLowerCase().replace(/^№ дела$/, 'номер дела')), sec = (String(url).match(/\/activity\s*\/([a-z]+)\//) || [])[1] || '';
  for (const m of src.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const id = (m[1].match(new RegExp('/courtsst/activity/' + sec + '/\\?(?:[^"\'\\s>]*[?&;])?id=(\\d{1,12})')) || [])[1]; if (!id && [...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].some(x => PSK_NO.test(pskTxt(x[1]).replace(/\s+/g, '')))) lost++; if (!id || !sec) continue; const c = {}; [...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].forEach((x, i) => { if (th[i]) c[th[i]] = pskTxt(x[1]); });
    if (!rows.some(x => x.id === id)) rows.push({ id, url: PSK_SITE + 'courtsst/activity/' + sec + '/?id=' + id, c });
  }
  return { rows, lost, head: th.some(x => /^номер дела/.test(x)) || pskNone(src), more: /[?&;]pn=\d/.test(src) && rows.length >= 20 };
}
const pskSides = c => Object.entries(c).filter(([k, v]) => v && /^(истец|ответчик|привлекаемое лицо|обвиняемый)/.test(k)).flatMap(([k, v]) => pskNames(v).map(name => ({ role: k[0].toUpperCase() + k.slice(1), name })));
const pskOk = p => !!p && p.status < 400 && !pageBlocked(p.text);
// карточка целиком: стороны — из списка дел, тексты — из раздела решений. Списки не открылись — карточка отдаётся и без них
async function pskRead(html, url, get) {
  const x = Object.assign(pskCard(html), { akts: [] }); let u; try { u = new URL(url); } catch (e) { return x; } const sec = (u.pathname.match(/^\/courtsst\/activity\/([a-z]+)\/?$/) || [])[1], id = u.searchParams.get('id');
  if (!x.card.number || !Object.prototype.hasOwnProperty.call(PSK_SEC, sec)) return x;
  try { const s = PSK_SITE + 'courtsst/activity/' + sec + '/?sf1=' + encodeURIComponent(x.card.number) + '&ms=0', p = await get(s), r = pskOk(p) ? pskList(p.text, s).rows.find(y => y.id === id) : null; if (r) x.card.parties = pskSides(r.c).concat(x.card.parties); } catch (e) { /* штатно: стороны — в другой раз */ }
  // адрес раздела решений стоит в карточке; в нём бывает перенос строки. Итога ещё нет — и текста нет
  const a = x.card.decided || x.flow.some(f => /^вынесен/i.test(f.result)) ? (pskSrc(html).match(/href\s*=\s*(["'])([^"']*\/dectexts?[a-z]*\/[^"']*)\1/i) || [])[2] : '';
  if (a) try {
    const s = new URL(decodeEntities(a).replace(/\s+/g, ''), PSK_SITE); s.protocol = 'https:'; if (s.hostname !== 'mirsud.pskov.ru') return x; const p = await get(s.href), l = pskOk(p) ? pskList(p.text, s.href).rows : [];
    for (const r of l.filter(y => (y.c['номер дела'] || '').replace(/\s+/g, '') === x.card.number).slice(0, PSK_ACTS)) {
      const q = await get(r.url); if (!pskOk(q)) continue; const f = pskFields(q.text), doc = pskTxt(f['документ 1 инст']), day = pskDay((doc.match(/ от (\d{2}\.\d{2}\.\d{4})/) || [])[1]);
      for (const h of String(f['тексты решений'] || '').matchAll(/href\s*=\s*["']?(\/files\/docs\/[^"'\s>]+)/gi)) x.akts.push({ kind: (pskDoc(doc) || 'Судебный акт').slice(0, 120), part: /резолютивн/i.test(doc), date: isoOf(day), file: PSK_SITE.slice(0, -1) + decodeEntities(h[1]) });
    }
  } catch (e) { /* штатно: тексты — при следующем обходе */ }
  return x;
}
// портал пишет «02-0011/41/2026» и ищет по этим знакам: номер, вписанный без нулей, дополняется
const pskPad = no => String(no).replace(/^\d(?=[а-я]?-)/i, '0$&').replace(/-(\d{1,3})\//, (m, d) => '-' + d.padStart(4, '0') + '/');
// дело без ссылки: по УИД или по номеру. Вид дела известен — один раздел, иначе все три. Своя карточка — та, где стоит тот же УИД
async function pskSearch(uid, no, vid, left) {
  const want = Object.keys(PSK_SEC).filter(k => PSK_SEC[k] === (vid === 'КАС' ? 'Гражданское' : vid)), secs = want.length ? want : Object.keys(PSK_SEC), q = no ? '?sf1=' + encodeURIComponent(pskPad(no)) + '&ms=0' : '?sf11=' + uid + '&ms=0';
  const r = { inst: 'i1', site: 'mirsud.pskov.ru', q: 'pskov', state: '', rows: [], part: false, open: PSK_SITE + 'courtsst/activity/' + secs[0] + '/' + q, ...(no ? { no } : {}) };
  const get = async u => { if (left() < 3000) throw new Error('время поиска истекло'); const p = await fetchPageSmart(u, Math.min(45000, left())); if (p.status >= 400) throw new Error('сайт не отдал страницу (HTTP ' + p.status + ')'); if (courtBusy(p)) throw new Error('сайт суда временно не отвечает (перегружен) — повторите позже'); await sleep(500); return p; };
  try {
    let cards = 0; for (const sec of secs) {
      const s = PSK_SITE + 'courtsst/activity/' + sec + '/' + q, l = pskList((await get(s)).text, s); if (!l.head) { r.state = 'unknown'; r.rows = []; r.err = 'страница не распознана'; return r; } if (l.more || l.lost) r.part = true;
      for (const x of l.rows) {
        const n = (x.c['номер дела'] || '').replace(/\s+/g, ''); if (no && mosNoKey(n) !== mosNoKey(no)) continue; if (cards >= PSK_CARDS) { r.part = true; break; } cards++;
        const c = pskCard((await get(x.url)).text).card; if (!c.number) { r.part = true; continue; } if (!no && c.uid && c.uid !== uid) continue;
        r.rows.push({ no: c.number, claim: '', date: c.registered ? c.registered.split('-').reverse().join('.') : '', sure: !!c.uid, priv: false, vid: sec === 'decisioncs' && /^\d{1,2}а-/i.test(c.number) ? 'КАС' : PSK_SEC[sec], who: pskSides(x.c).map(y => y.role + ': ' + y.name).join('; ').slice(0, 600), info: [c.court, c.category].filter(Boolean).join('; ').slice(0, 300), url: x.url });
      }
    }
    r.state = r.rows.length ? 'found' : r.part ? 'error' : 'none'; if (r.state === 'error') r.err = 'список дел прочитан не полностью';
  } catch (e) { r.state = 'error'; r.rows = []; r.err = errText(e); }
  return r;
}
// «Найти мои дела» по доверителю: портал показывает только стороны, адвоката — нет. Ищет по началу имени в виде «Фамилия И.О.»; счёта записей не пишет,
// страница — 20 дел, есть ли следующая — видно по стрелке. Проверено на портале 31.12.2026
const PSK_FIND = { pskI: ['decisioncs', 'sf12'], pskO: ['decisioncs', 'sf13'], pskA: ['decisionas', 'sf12'], pskU: ['decisionus', 'sf12'] }, pskFind = q => Object.prototype.hasOwnProperty.call(PSK_FIND, q);
const pskCasesUrl = (q, name, from, page) => PSK_SITE + 'courtsst/activity/' + PSK_FIND[q][0] + '/?' + (page > 1 ? 'pn=' + (page - 1) + '&' : '') + PSK_FIND[q][1] + '=' + cp1251Url(mosName(name)) + (from ? '&sf2=' + from : '') + '&ms=0';
function pskCasesPage(html, url, page) {
  const src = pskSrc(html), l = pskList(html, url), next = /class\s*=\s*["']next active["']/i.test(src), rows = [], none = pskNone(src); let bad = l.lost;
  for (const x of l.rows) {
    const c = x.c, no = (c['номер дела'] || '').replace(/\s+/g, ''); if (!PSK_NO.test(no)) { bad++; continue; }
    rows.push({ id: x.id, no, also: [], date: isoOf(pskDay(c['дата дела'])), cat: (c['категория'] || c['статья коап'] || c['статья ук'] || '').slice(0, 300), sides: pskSides(c).map(y => (y.role + ': ' + y.name).slice(0, 300)).slice(0, 40), court1: '', no1: '', judge: (c['судья'] || '').slice(0, 80), done: '',
      res: (c['текущее состояние'] || c['состояние'] || '').slice(0, 160), url: x.url, court: pskPlace(c['№ участка мс'] || no.split('/')[1]), kind: '' });
  }
  const n = rows.length + bad, a = (page - 1) * 20 + 1, b = n ? a + n - 1 : 0;
  // следующая страница есть — всего дел заведомо больше, чем прочитано; точный счёт известен на последней
  return { rows, bad, total: none ? 0 : n ? b + (next ? 1 : 0) : -1, a, b, next: next && n ? page + 1 : 0, vn: '', srvs: [], size: 20, state: n ? 'found' : none ? 'none' : pageBlocked(html) ? 'captcha' : 'unknown' };
}
// ── v3.65 (O-180): порталы мировых судей Чечни (*.mirsud-chr.ru), Ставропольского края (stavmirsud.ru), ХМАО (mirsud86.ru) и ЯНАО (mirsud.yanao.ru) ──
// Татарстан (<участок>.mirsud.tatarstan.ru) — та же платформа (robots.txt и вид сайта совпадают), но настоящей карточки ещё не видели: читается тем же разбором.
// Одна разметка (снята с двадцати пяти настоящих карточек 31.12.2026): поля — таблица «подпись | значение», разделы — по заголовкам h3. Карточка открывается
// по ссылке. Поиск портала закрыт проверкой Google и robots.txt — коллектор его не трогает: дело находит человек и вставляет ссылку.
// «Дата окончания» бывает и у идущего дела, поэтому дата решения берётся из истории состояний; судебный приказ решением не называется.
const MSP_NO = /(?:^|[^0-9А-Яа-я])(\d{1,2}[а-я]?-\d{1,6}\/\d{1,4}\/\d{4})(?!\d)/gi;
const mspHost = h => { h = String(h || '').toLowerCase().replace(/\.$/, '').replace(/^www\./, ''); return h === 'stavmirsud.ru' || h === 'mirsud86.ru' || h === 'mirsud.yanao.ru' || /^[a-z]+(?:-[a-z]+)*-\d{1,3}\.mirsud-chr\.ru$/.test(h) || /^[a-z]+(?:-[a-z]+)*\d{0,3}\.mirsud\.tatarstan\.ru$/.test(h); };
const mspOut = v => (/удовлетвор|отказан|прекращ|без рассмотрени|возвращ/i.test(v) ? v : '');
function mspRead(html, url) {
  const src = pskSrc(html), page = { hearings: [], acts: [], judge: '' }, flow = [], card = { parties: [] }, akts = [], none = { page, flow, card, akts }, parts = src.split(/<h3\b[^>]*>/i), f = {};
  for (const m of parts[0].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) { const x = [...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(y => y[1]); if (x.length > 1) f[pskTxt(x[0]).replace(/^C(?=удья)/, 'С').toLowerCase()] = x[1]; }
  const pick = re => f[Object.keys(f).find(k => re.test(k))] || '', v = re => pskTxt(pick(re)), nos = [...v(/^номер дела/).matchAll(MSP_NO)].map(m => m[1]);
  // раздел по заголовку: { head, rows: [[ячейки]], raw: [[разметка]] }
  const sec = re => { const p = parts.slice(1).find(x => re.test(pskTxt(x.split(/<\/h3>/i)[0]))); if (!p) return null; const t = (p.split(/<table\b/i)[1] || '').split(/<\/table>/i)[0], raw = [...t.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(x => [...x[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(y => y[1])); return raw.length ? { head: raw[0].map(pskTxt), rows: raw.slice(1).map(r => r.map(pskTxt)), raw: raw.slice(1) } : null; };
  const hist = sec(/^история состояний/i); if (!nos.length || !hist) return none;
  // с нового года — новый номер, прежний рядом в скобках: «02-0005/1/2027 (02-2409/1/2026)»
  const was = (v(/^номер дела/).match(/\(([^()]*)\)/) || [])[1] || '', old = [...was.matchAll(MSP_NO)].map(m => m[1]).pop() || '';
  const crumb = [...parts[0].matchAll(/<a\b[^>]*href\s*=\s*["'](?:https?:\/\/[a-z0-9.-]+)?\/?(?:\d{1,3})?\/?["'][^>]*>([\s\S]*?)<\/a>/gi)].map(x => pskTxt(x[1])).find(x => /^судебный участок\s*№/i.test(x)) || '';
  Object.assign(card, { number: nos[0], was: old && old !== nos[0] ? old : '', uid: (v(/^уникальный идентификатор/).toUpperCase().match(/\d{2}[A-Z]{2}\d{4}-\d{2}-\d{4}-\d{6}-\d{2}/) || [''])[0], judge: v(/^судья/).slice(0, 120), court: crumb.slice(0, 200), category: v(/^(категория|статья)/).slice(0, 300), registered: isoOf(pskDay(v(/^дата (регистрации|поступления)/))) });
  const side = (role, name) => { const n = pskTxt(name).slice(0, 300); if (n && !card.parties.some(p => p.role === role && p.name === n)) card.parties.push({ role, name: n }); };
  // уголовное: в ХМАО — «Подсудимый», в Ставрополье — «Стороны»; роли в ХМАО — «<strong>Истец: </strong>Имя<br>»
  { const h = pick(/^(стороны|подсудим)/); let role = ''; for (const m of h.matchAll(/<strong\b[^>]*>([^<]*):\s*<\/strong>([\s\S]*?)(?=<br|<strong|$)/gi)) side(pskTxt(m[1]), m[2]); for (const d of h.matchAll(/<(div|span)\b[^>]*class\s*=\s*["']([^"']*)["'][^>]*>([\s\S]*?)<\/\1>/gi)) { if (/small-heading/.test(d[2])) role = pskTxt(d[3]).replace(/\s*:$/, ''); else if (/paragraph/.test(d[2])) side(role || 'Сторона', d[3]); else if (/participant-with-article/.test(d[2])) side('Подсудимый', d[3]); }
    const a = [...h.replace(/<span\b[\s\S]*?<\/span>/gi, '|').matchAll(/\((Ст\.[^)]*)\)/gi)].map(y => pskTxt(y[1]).replace(/\s*;\s*$/, '').replace(/;\s*;/g, ';')); if (a.length) card.category = [...new Set(a)].join('; ').slice(0, 300); }
  { const h = pick(/^привлекаемое лицо/), l = [...h.matchAll(/<div\b[^>]*>([\s\S]*?)<\/div>/gi)].map(y => y[1]); for (const n of l.length ? l : [h]) side('Привлекаемое лицо', n); }
  page.judge = card.judge; for (const k of ['was', 'uid', 'judge', 'court', 'category', 'registered']) if (!card[k]) delete card[k];
  let last = null, off = false; for (const r of hist.rows) {
    const date = pskDay(r[0]); if (!date || !r[1]) continue; const m = pskMove(r[2] || '', r[1], date); flow.push(m);
    if (/^вынесен/i.test(m.result) && !/^вступило/i.test(r[1])) { if (!/дополнительн/i.test(m.result)) { last = m; off = false; } } else if (/^отмен[её]н/i.test(r[1]) || /^определение об отмене/i.test(r[2] || '')) off = true;
  }
  // материал исполнения («13-…») — не само дело: его определение не решение по делу
  const mat = /^0?13/.test(card.number) || /\/cases\/[a-z-]*(?:-exec|material|claim)[a-z-]*\//i.test(String(url));
  if (last && !off && !mat && !/приказ/i.test(last.result)) { card.decided = isoOf(last.date); const out = mspOut(v(/^текущее состояние/).replace(/,?\s*\d{2}\.\d{2}\.\d{4}.*$/, '')); if (/о прекращении/i.test(last.result)) card.result = 'Производство по делу прекращено'; else if (out && /решение/i.test(last.result)) card.result = out; }
  const ses = sec(/^судебные заседания/i); if (ses) {
    const at = re => ses.head.findIndex(x => re.test(x)), iZ = at(/^зал/i), iS = at(/^стадия/i), iT = at(/^тип/i), iR = at(/^результат/i), iB = at(/^основание/i), g = (r, i) => (i >= 0 ? r[i] || '' : '');
    for (const r of ses.rows) { const m = (r[0] || '').match(/^(\d{2}\.\d{2}\.\d{4})(?:\s+(\d{1,2}:\d{2}))?/), date = m ? pskDay(m[1]) : ''; if (!date) continue; const word = [g(r, iS), g(r, iT)].find(x => /заседани|беседа|собеседовани/i.test(x)) || 'Судебное заседание'; page.hearings.push({ date, time: m[2] && !/^0?0:00$/.test(m[2]) ? m[2].padStart(5, '0') : '', room: g(r, iZ).slice(0, 120), label: word, result: [g(r, iR), g(r, iB)].filter(Boolean).join(' — ') }); }
  }
  // текст акта — файл портала; «Публикация запрещена» — ссылка без адреса файла
  const docs = sec(/^документы/i); if (docs) docs.raw.forEach((r, i) => { const href = (r.join(' ').match(/href\s*=\s*["']([^"']*\/docs\/content\/[^"']+)["']/i) || [])[1]; if (!href) return; let u; try { u = new URL(decodeEntities(href), url); } catch (e) { return; } if (!mspHost(u.hostname) || u.hostname !== new URL(url).hostname) return; const kind = docs.rows[i][1] || 'Судебный акт'; akts.push({ kind: kind.slice(0, 120), part: /резолютивн/i.test(kind), date: isoOf(pskDay(docs.rows[i][0])), file: u.href }); });
  return { page, flow, card, akts };
}
// «2-11/99/2026» в деле и «02-0011/99/2026» на портале — один номер: в деле он остаётся таким, как вписан
const mspOwnNo = (card, own) => { if (card && card.number && own && PSK_NO.test(normCaseNo(own)) && mosNoKey(card.number) === mosNoKey(own)) card.number = own; return card; };
// v3.19 (аудит 14.10.2026): куда коллектор не ходит — внутренние сети и служебные адреса облака (169.254.169.254 — метаданные функции
// с её токеном), localhost, *.local, *.internal; переадресация — только в пределах сайта ссылки; страница — не больше PAGE_MAX
const PAGE_MAX = 5 * 1024 * 1024;
const REDIRECTS_MAX = 5;
function netHostBad(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) { const a = +m[1], b = +m[2]; return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224; }
  if (h.includes(':')) return h === '::1' || h === '::' || /^f[cd]/.test(h) || /^fe[89ab]/.test(h) || h.startsWith('::ffff:');
  return false;
}
const siteOf = h => String(h || '').toLowerCase().replace(/\.$/, '').split('.').filter(Boolean).slice(-2).join('.');
function sameCourtSite(a, b) {
  const ha = hostOf(a), hb = hostOf(b); if (!ha || !hb) return false;
  if (ha === hb) return true;
  if (hostKind(a) === 'mos' && hostKind(b) === 'mos') return true;
  return siteOf(ha) === siteOf(hb);
}
// отказ по правилу (чужой сайт, внутренний адрес, размер) — окончательный: повтор по http и повтор через паузу его не меняют
const finalErr = m => Object.assign(new Error(m), { final: true });
const pageTooBig = max => finalErr('страница больше ' + Math.round(max / 1048576) + ' МБ — коллектор её не читает');
async function readCapped(r, max) {
  const len = Number(r.headers && typeof r.headers.get === 'function' ? r.headers.get('content-length') : 0) || 0;
  if (len > max) throw pageTooBig(max);
  if (r.body && typeof r.body.getReader === 'function') {
    const rd = r.body.getReader(); const parts = []; let got = 0;
    for (;;) {
      const { done, value } = await rd.read(); if (done) break;
      got += value.length;
      if (got > max) { try { await rd.cancel(); } catch (e) { /* штатно: поток уже закрыт */ } throw pageTooBig(max); }
      parts.push(value);
    }
    const buf = new Uint8Array(got); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
    return buf;
  }
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.length > max) throw pageTooBig(max);
  return buf;
}
async function fetchPage(url, timeoutMs, bin) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs || 25000);
  try {
    let cur = url;
    for (let hop = 0; ; hop++) {
      let pu = null; try { pu = new URL(cur); } catch (e) { throw finalErr('некорректный адрес страницы'); }
      if (!/^https?:$/.test(pu.protocol) || netHostBad(pu.hostname)) throw finalErr('адрес не похож на сайт суда (' + pu.protocol + '//' + pu.hostname + ') — коллектор туда не обращается');
      // v3.27: послабления TLS — только у сайта суда *.sudrf.ru (проверяется адрес КАЖДОГО перехода; секретов в этих запросах нет)
      // v3.55: участок msudrf.ru — только https и только страница «Госпошлина»
      const ms = hostIn(pu.hostname, 'msudrf.ru'); if (ms && !(pu.protocol === 'https:' && msHost(pu.hostname) && pu.pathname + pu.search === MS_FEE)) throw finalErr('сайт участка: коллектор читает только страницу «Госпошлина»');
      const relaxed = ms ? msDispatcher() : tlsRelaxedFor(pu.hostname) ? courtDispatcher() : null;
      const r = await fetch(cur, Object.assign({
        signal: ctrl.signal, redirect: 'manual',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml',
          'Accept-Language': 'ru-RU,ru;q=0.9'
        }
      }, relaxed ? { dispatcher: relaxed } : {}));
      const loc = r.status >= 300 && r.status < 400 && r.headers && typeof r.headers.get === 'function' ? r.headers.get('location') : null;
      if (loc) {
        try { if (r.body && typeof r.body.cancel === 'function') await r.body.cancel(); } catch (e) { /* штатно: тело переадресации не нужно */ }
        if (hop >= REDIRECTS_MAX) throw finalErr('сайт суда переадресует больше ' + REDIRECTS_MAX + ' раз');
        let next = ''; try { next = new URL(loc, cur).href; } catch (e) { throw finalErr('сайт суда переадресовал на некорректный адрес'); }
        if (!sameCourtSite(url, next)) throw finalErr('сайт суда переадресовал на другой сайт (' + (hostOf(next) || 'адрес не распознан') + ') — проверьте ссылку в деле');
        cur = next; continue;
      }
      const buf = await readCapped(r, PAGE_MAX);
      return bin ? { status: r.status, buf: Buffer.from(buf), url: cur } : { status: r.status, text: decodeBody(buf), url: cur };
    }
  } finally { clearTimeout(timer); }
}
// v3.19: запрос функции с пределом ожидания; тело ответа читается в пределах того же ожидания. Ответ — { status, ok, text }.
async function fetchT(url, opt, ms) {
  const lim = Number(ms) || 30000;
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), lim);
  try {
    const r = await fetch(url, Object.assign({}, opt || {}, { signal: ctrl.signal }));
    const text = await r.text();
    return { status: r.status, ok: r.status >= 200 && r.status < 300, text };
  } catch (e) {
    if ((e && e.name === 'AbortError') || ctrl.signal.aborted) throw new Error('нет ответа за ' + Math.round(lim / 1000) + ' с (' + (hostOf(url) || 'адрес') + ')');
    throw e;
  } finally { clearTimeout(timer); }
}
const jsonOf = t => { try { return JSON.parse(t); } catch (e) { return null; } };
const SEND_MAX_BYTES = 1800000;
async function sendEvents(cfg, events) {
  let sent = 0, added = 0, updated = 0;
  // v3.29 (Д-55): пачка — не больше 300 событий и SEND_MAX_BYTES байт: тело text/plain облако кодирует в base64 (предел ≈2,75 МБ),
  // а событие акта с текстом — до ≈60 КБ
  const chunks = []; let cur = [], size = 0;
  for (const e of events) { const b = Buffer.byteLength(JSON.stringify(e), 'utf8') + 1; if (cur.length && (cur.length >= 300 || size + b > SEND_MAX_BYTES)) { chunks.push(cur); cur = []; size = 0; } cur.push(e); size += b; }
  if (cur.length) chunks.push(cur);
  for (const chunk of chunks) {
    // v3.19: доставка пачки — с пределом ожидания (SEND_TIMEOUT_MS, по умолчанию 45 с)
    const r = await fetchT(cfg.bridge, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ secret: cfg.secret, action: 'eventsput', mode: 'merge', events: chunk })
    }, Number(process.env.SEND_TIMEOUT_MS) || 45000);
    const j = jsonOf(r.text);
    if (!j || !j.ok) throw new Error('сервер ответил: ' + (j && j.error ? j.error : 'HTTP ' + r.status));
    sent += chunk.length; added += Number(j.added || 0); updated += Number(j.updated || 0);
  }
  return { sent, added, updated };
}

// ── ядро сбора (общее для компьютера и облачной функции) ─────────────
// deadlineMs — мягкий бюджет времени: 0 = без лимита; при исчерпании сбор
// останавливается, отправляется собранное, статус помечается partial.
const seenKey = (c, l) => h8(String(c.number || '') + '|' + l.url + (l.pid ? '|' + l.pid : ''));
const NEAR_DAYS = 3;
// v3.43: столько неудач подряд у одного сайта — и его остальные ссылки откладываются до следующего запуска
const DEAD_MAX = 3;
async function collectRun(pack, cfg, logf, deadlineMs) {
  const delay = Number(cfg.delayMs) || 2500;
  const sinceDays = Number(cfg.sinceDays) || 45;
  const parallel = Math.max(1, Math.min(6, Number(cfg.parallel) || 3)); // v3.4: разных судов одновременно
  // v3.29 (Д-53): список дня — один запрос на суд и день (в нём все судьи), событие «расписание судьи» — на каждое дело
  const byId = new Map(), JD_LISTS = new Map();
  const stats = { cases: pack.cases.length, pages: 0, blocked: 0, kadSkipped: 0, unparsed: 0, failed: 0, flowRows: 0, errors: [], partial: false };
  // задачи сгруппированы по хосту: внутри суда — по очереди с паузой, разные суды — параллельно
  const groups = new Map();
  const sd = sdCfg(cfg); const sdCache = {}; stats.kadViaSudodelo = 0; stats.kadCreated = 0; // v3.5
  for (const c of pack.cases) for (const l of (c.links || [])) {
    if (pack.done && pack.done(c, l)) continue;
    const kind = hostKind(l.url); if (kind === 'bad' && pack.done) continue;
    if (kind === 'bad') { stats.failed++; stats.errors.push({ number: c.number, stage: l.stage, err: 'некорректная ссылка' }); logf(`✗ ${c.number}: некорректная ссылка (${l.stage})`); continue; }
    if (kind === 'kad') {
      if (!sd) { stats.kadSkipped++; logf(`— ${c.number}: КАД Арбитр пропущен (антибот) — подключите API СУДиДЕЛО (SUDODELO_API_KEY) или «Электронный страж»: ${l.url}`); continue; }
      (groups.get('sudodelo') || groups.set('sudodelo', []).get('sudodelo')).push({ c, l, sd: true }); continue;
    }
    const h = hostOf(l.url); (groups.get(h) || groups.set(h, []).get(h)).push({ c, l });
  }
  // v3.42: pack.order(c, l) — место ссылки в очереди (меньше — раньше); без него порядок прежний. Сортировка устойчивая
  const rankOf = t => pack.order ? pack.order(t.c, t.l) : '';
  const queue = [...groups.values()].map(list => ({ busy: false, list: list.map(t => ({ ...t, r: rankOf(t) })).sort((a, b) => a.r < b.r ? -1 : a.r > b.r ? 1 : 0) }));
  stats.tried = new Map(); stats.read = new Set(); stats.left = 0; stats.off = 0; stats.offHosts = []; stats.why = new Map();
  // v3.43: счёт неудач сайта продолжается с прежней части цепочки: молчавший остаётся отложенным
  stats.dead = {}; stats.akts = new Map();
  const setOff = (g, host) => { stats.off += g.list.length; stats.offHosts.push({ host, n: g.list.length }); for (const x of g.list) stats.why.set(seenKey(x.c, x.l), 'сайт суда ' + host + ' не отвечает'); g.list = []; };
  for (const g of queue) { const host = hostOf(g.list[0].l.url); g.dead = stats.dead[host] = Number(pack.dead && pack.dead[host]) || 0; if (g.dead >= DEAD_MAX) setOff(g, host); }
  // v3.37 (Су5): номер суда, который стоит у разных дел программы (одинаковые номера в разных судах), — ключи их событий различаются
  const noOwners = new Map();
  const own = (map, c) => { for (const l of (c.links || [])) { const k = normCaseNo(l.courtNo || c.courtNo || ''); if (k) (map.get(k) || map.set(k, new Set()).get(k)).add(String(c.number || '')); } };
  // v3.41: недельное дело обходится не каждый день — считать его у остальных нельзя: их ключи менялись бы от дня к дню
  for (const c of pack.cases) if (!c.wk) own(noOwners, c);
  const wkOwners = new Map(); for (const c of pack.weekly || []) own(wkOwners, c); stats.wk = new Set(); stats.src = new Map(); stats.wkTried = new Set(); stats.wkOk = new Set();
  async function one({ c, l, sd: viaSd }, quick) {
    const noK = normCaseNo(l.courtNo || c.courtNo || '');
    const dupNo = (c.wk ? new Set([String(c.number || ''), ...(noOwners.get(noK) || []), ...(wkOwners.get(noK) || [])]) : noOwners.get(noK) || new Set()).size > 1;
    const colKey = id => dupNo && !/^jd\|/.test(id) ? id + '|n:' + h8(String(c.number || '')) : id;
    const mk = e => { if (e) e.externalId = colKey(String(e.externalId)); const m = pidMark(e, l.pid, l.cpid); if (e) { stats.src.set(e.externalId, h8(l.url)); if (c.wk) stats.wk.add(e.externalId); } return m; };
    if (viaSd) { // v3.5: КАД через СУДиДЕЛО
      try {
        const r = await sdCollectLink(sd, c, l, cfg, logf, sdCache);
        for (const e of r.events) { mk(e); byId.set(e.externalId, e); } if (r.events.length) stats.read.add(seenKey(c, l));
        if (r.created) stats.kadCreated++; else if (!r.missing) { stats.kadViaSudodelo++; stats.pages++; stats.flowRows += r.flow || 0; logf(`✓ ${c.number} (${l.stage}, КАД через СУДиДЕЛО): заседаний ${r.hearings || 0}, движение ${r.flow || 0}`); }
      } catch (e) { stats.failed++; stats.errors.push({ number: c.number, stage: l.stage, err: errText(e) }); logf(`✗ ${c.number} (${l.stage}, СУДиДЕЛО): ${errText(e)}`); }
      return;
    }
    // v3.14: вид сайта нужен здесь (tryAA ниже); в 3.13 kind был объявлен только в цикле группировки — «kind is not defined»
    const kind = hostKind(l.url);
    const apply = (page, flow, cardP, uidOnPage, via, cmpP) => { // v3.13: общий хвост — события из разобранной карточки; v3.20: cmpP — жалобы
      stats.flowRows += flow.length;
      // v3.30: у материала свой номер (из ссылки или карточки), номер основного дела ему чужой
      const ctx = { number: c.number, uid: uidOnPage, courtNo: l.courtNo || (l.mat ? cardP.number || '' : c.courtNo), stage: l.stage, url: l.url, sinceDays, judge: page.judge || cardP.judge || '', court: cardP.court || '' };
      // v3.37 (Су3): ключи будущих заседаний этой ссылки — для списка hearlist ниже
      const today0 = todayISO(), fut = [];
      for (const e of buildEvents(page, { ...ctx, today: today0 })) { mk(e); byId.set(e.externalId, e); if (e.eventType === 'hearing' && e.date >= today0) fut.push(e.externalId); }
      for (const e of buildFlowEvents(flow, ctx)) { mk(e); byId.set(e.externalId, e); }
      const cardEv = buildCardEvent(cardP, ctx); if (cardEv) { mk(cardEv); byId.set(cardEv.externalId, cardEv); } // v3.7
      // v3.20: жалобы — событиями complaint
      const cmpEv = buildComplaintEvents(cmpP || [], ctx); for (const e of cmpEv) { mk(e); byId.set(e.externalId, e); } stats.complaints = (stats.complaints || 0) + cmpEv.length;
      const empty = !page.hearings.length && !page.acts.length && !flow.length && !cmpEv.length;
      if (empty) { stats.unparsed++; stats.why.set(seenKey(c, l), 'страница открылась, но таблиц дела на ней не видно'); logf(`· ${c.number} (${l.stage}${via ? ', ' + via : ''}): таблицы не распознаны — откройте страницу глазами`); }
      else logf(`✓ ${c.number} (${l.stage}${via ? ', ' + via : ''}): заседаний ${page.hearings.length}, актов ${page.acts.length}, движение ${flow.length}${cmpEv.length ? ', жалоб ' + cmpEv.length : ''}${uidOnPage ? ', УИД ✓' : ''}`);
      // v3.37 (Су3): страница прочитана и таблица заседаний на ней узнана (хоть одна строка) — список будущих заседаний ссылки;
      // без узнанной таблицы список не уходит: пустой список снял бы с календаря все даты дела
      if (!empty && page.hearings.length) { const hl = hearListEvent(fut, ctx, today0); mk(hl); byId.set(hl.externalId, hl); }
      if (c.wk && !empty) stats.wkOk.add(h8(l.url)); if (!empty) stats.read.add(seenKey(c, l));
      return !empty;
    };
    // v3.28: тексты свежих актов (до ACT_TEXT_PER_CASE на ссылку) и расписание судьи на день ближайшего заседания (до JD_PER_RUN за прогон)
    // v3.29 (Д-56): ссылки на тексты и список дня — от адреса, по которому страница открылась (после повтора по http или переадресации)
    const extras = async (html, page, cardP, pageUrl) => {
      const no = l.courtNo || c.courtNo || '', today = todayISO(), base = pageUrl || l.url;
      // v3.29 (Д-52): у ссылки рассмотрения ключ события несёт хвост «|p:<id>» (pidMark); (мелочь 15) предел — после отбора своих событий
      const evOf = a => { const k = colKey(`sud|${no || c.number || l.url}|${isoOf(a.date)}|-|act`), p = String(l.pid || '').trim(); return byId.get(k) || (p ? byId.get(k + '|p:' + p) : null); };
      const todo = parseActLinks(html, base).filter(x => isoOf(x.date) && isoOf(x.date) >= shiftISO(today, -ACT_TEXT_DAYS)).map(a => ({ a, ev: evOf(a) })).filter(x => x.ev && !x.ev.actText).slice(0, ACT_TEXT_PER_CASE);
      for (const { a, ev } of todo) {
        try { await sleep(Math.min(delay, 1500)); const t = await fetchPageSmart(a.url, cfg.timeoutMs, logf);
          // v3.29 (Д-56): капча, блокировка и «текст не опубликован» — не текст акта
          if (t.status >= 400 || pageBlocked(t.text)) { stats.actTextErrors = (stats.actTextErrors || 0) + 1; logf(`   текст акта ${a.date}: сайт не отдал страницу (HTTP ${t.status}${pageBlocked(t.text) ? ', похоже на капчу/блокировку' : ''})`); continue; }
          const txt = actTextOf(t.text); if (txt.length > 200 && !ACT_NOTEXT_RE.test(txt)) { ev.actText = txt; stats.actTexts = (stats.actTexts || 0) + 1; } }
        catch (e) { stats.actTextErrors = (stats.actTextErrors || 0) + 1; logf(`   текст акта ${a.date}: ${errText(e)}`); }
      }
      const judge = page.judge || cardP.judge || ''; if (!judge) return;
      for (const h of page.hearings) {
        const d = isoOf(h.date); if (!d || d < today || d > shiftISO(today, JD_AHEAD_DAYS)) continue;
        const k = hostOf(base) + '|' + d; let list = JD_LISTS.get(k);
        if (list === undefined) {
          if (JD_LISTS.size >= JD_PER_RUN) continue; JD_LISTS.set(k, null); list = null;
          try { await sleep(Math.min(delay, 1500)); const t = await fetchPageSmart(dayListUrl(base, d), cfg.timeoutMs, logf);
            if (t.status < 400 && !pageBlocked(t.text)) list = parseDayList(t.text); else logf(`   расписание судьи ${h.date}: сайт не отдал страницу (HTTP ${t.status})`); }
          catch (e) { logf(`   расписание судьи ${h.date}: ${errText(e)}`); }
          JD_LISTS.set(k, list);
        }
        if (!list) continue;
        const ev = judgeDayEvent(list, { judge, date: d, url: base, courtNo: no, number: c.number, court: cardP.court || '' }); if (ev) { pidMark(ev, l.pid, l.cpid); byId.set(ev.externalId, ev); stats.judgeDays = (stats.judgeDays || 0) + 1; }
      }
    };
    const tryAA = async (why) => { // v3.13: карточка через API Assist
      if (!(kind === 'sudrf' && aaEnabled())) return false;
      try { const m = aaToPage(await aaFetchCase(l.url, cfg.timeoutMs)); stats.apiAssist = (stats.apiAssist || 0) + 1; if (why) logf(`   ${why} — карточка через API Assist`); apply(m.page, m.flow, m.card, m.card.uid || c.uid || '', 'API Assist'); return true; }
      catch (e) { stats.apiAssistErrors = (stats.apiAssistErrors || 0) + 1; logf(`   API Assist: ${errText(e)}`); return false; }
    };
    let got = false;
    try {
      if (AA.mode === 'primary' && await tryAA('')) return;
      // v3.43: сайт уже не ответил в этом запуске — без повтора: одна мёртвая ссылка с повторами занимает больше полутора минут
      const r = quick ? await fetchPageSmart(l.url, cfg.timeoutMs, logf) : await fetchPageRetry(l.url, cfg.timeoutMs, logf, Math.max(2000, delay));
      got = true; if (courtDown(r)) throw new Error(DOWN_TXT); stats.pages++; let pm = null;
      if (r.status >= 400 || pageBlocked(r.text)) {
        if (AA.mode !== 'primary' && await tryAA(`сайт суда не отдал страницу (HTTP ${r.status})`)) return;
        stats.blocked++; stats.why.set(seenKey(c, l), 'сайт суда не отдал страницу (HTTP ' + r.status + (pageBlocked(r.text) ? ', похоже на проверку браузера' : '') + ')'); logf(`⚠ ${c.number} (${l.stage}): сайт суда не отдал страницу (HTTP ${r.status}${pageBlocked(r.text) ? ', похоже на капчу/блокировку' : ''}) — проверьте вручную`);
      } else if (!(pm = pageMatchesCase(r.text, l, c)).ok) { // v3.6: страница не про это дело; v3.20: дело узнаётся и по УИД, и по любому его номеру
        // v3.17: названо, какой номер на странице; номеров дел на странице нет вовсе — это нераспознанная страница, а не «другое дело»
        const found = pm.found;
        if (found.length) { stats.linkMismatch = (stats.linkMismatch || 0) + 1; stats.errors.push({ number: c.number, stage: l.stage, err: 'ссылка ведёт на другое дело: на странице номер ' + found.join(', ') + ', а в деле ' + pm.known.join(', ') + (c.uid ? ' (и УИД дела на странице нет)' : '') }); }
        else { stats.unparsed++; stats.errors.push({ number: c.number, stage: l.stage, err: 'страница не распознана: на ней нет номера дела — получено ' + pageBrief(r) + ' (возможно, сайт суда показал облаку страницу проверки, а не дело)' }); }
        logf(`⚠ ${c.number} (${l.stage}): на странице суда нет номера ${l.courtNo}${found.length ? ' (на странице ' + found.join(', ') + ')' : ' и вообще нет номера дела'}; события не отправлены: ${l.url}`);
      } else {
        // v3.20: номера своей инстанции на странице нет, дело узнано по УИД или другому номеру — страница читается; в журнале назван номер со
        // страницы (карточка дела в программе предложит исправить номер)
        if (pm.byUid || pm.byOther) logf(`· ${c.number} (${l.stage}): номера ${l.courtNo} на странице нет, дело узнано по ${pm.byUid ? 'УИД' : 'номеру ' + pm.byOther}${pm.found.length ? '; на странице номер ' + pm.found.join(', ') : ''} — проверьте номер в деле`);
        const psk = kind === 'pskov' ? await pskRead(r.text, r.url || l.url, async u => { await sleep(Math.min(delay, 1500)); return fetchPageSmart(u, cfg.timeoutMs, logf); }) : kind === 'msport' ? mspRead(r.text, r.url || l.url) : null; if (psk) mspOwnNo(psk.card, l.courtNo || c.courtNo);
        const page = psk ? psk.page : parseCasePage(r.text), flow = psk ? psk.flow : parseFlow(r.text), cardP = psk ? psk.card : mosCard(parseCaseCard(r.text), l.url), cmpP = psk ? [] : parseComplaints(r.text); // v3.11: суд страницы (из title) — в события
        if (!page.hearings.length && !page.acts.length && !flow.length && !cmpP.length && AA.mode !== 'primary' && await tryAA('таблицы не распознаны')) return;
        apply(page, flow, cardP, parseUid(r.text) || c.uid || '', '', cmpP);
        if (kind === 'sudrf') await extras(r.text, page, cardP, r.url);
        // v3.48: судебные акты страницы; что уже известно — в pack.akts (слепок)
        if (kind === 'sudrf' || kind === 'mos' || psk) {
          const sk = seenKey(c, l), ctx = { number: c.number, uid: parseUid(r.text) || c.uid || '', courtNo: l.courtNo || (l.mat ? cardP.number || '' : c.courtNo) || '', stage: l.stage, url: l.url, judge: page.judge || cardP.judge || '', court: cardP.court || '', pageNo: cardP.number || '', pageUid: parseUid(r.text) || '' };
          const x = await aktEvents(psk ? psk.akts : aktList(r.text, kind, r.url, cardP, todayISO()), ctx, { known: pack.akts && pack.akts[sk], wk: !!c.wk, timeoutMs: cfg.timeoutMs, pause: Math.min(delay, 1500), logf });
          stats.akts.set(sk, x.known); stats.actTexts = (stats.actTexts || 0) + x.events.length; stats.actTextErrors = (stats.actTextErrors || 0) + x.errors;
          for (const e of x.events) { mk(e); byId.set(e.externalId, e); }
        }
      }
    } catch (e) {
      if (await tryAA(`сайт суда: ${errText(e)}`)) return;
      stats.failed++; stats.errors.push({ number: c.number, stage: l.stage, err: errText(e) });
      logf(`✗ ${c.number} (${l.stage}): ${errText(e)}`);
      return got || (e && e.final) ? '' : 'net';
    }
  }
  // v3.43: stopped — время вышло и отсрочка тоже: начатые страницы не дожидаемся, иначе облако оборвёт запуск и не доставится ничего
  let stopped = false; const flying = new Set();
  async function worker() {
    for (;;) {
      if (stopped) return;
      let g = null; for (const x of queue) if (!x.busy && x.list.length && (!g || x.list[0].r < g.list[0].r)) g = x;
      if (!g) return;
      if (deadlineMs && Date.now() > deadlineMs) { if (!stats.partial) { stats.partial = true; logf('⏱ Время запуска исчерпано — сбор остановлен, следующий запуск начнёт с непройденных ссылок'); } return; }
      const task = g.list.shift(); g.busy = true; flying.add(task);
      try {
        const res = await one(task, g.dead > 0); if (stopped) return;
        stats.tried.set(seenKey(task.c, task.l), new Date().toISOString()); flying.delete(task);
        if (task.c.wk && ![...flying].some(x => x.c === task.c) && !queue.some(x => x.list.some(y => y.c === task.c))) stats.wkTried.add(h8(task.c.links[0].url));
        g.dead = stats.dead[hostOf(task.l.url)] = res === 'net' ? (g.dead || 0) + 1 : 0;
        if (g.dead >= DEAD_MAX && g.list.length) {
          const host = hostOf(task.l.url); logf(`⏸ ${host}: сайт не отвечает — отложено ссылок: ${g.list.length}`); setOff(g, host);
        }
        await sleep(delay);
      } finally { g.busy = false; flying.delete(task); }
    }
  }
  const work = Promise.all(Array.from({ length: Math.min(parallel, queue.length || 1) }, () => worker()));
  let hard = null;
  if (deadlineMs) await Promise.race([work, new Promise(r => { hard = setTimeout(r, Math.max(0, deadlineMs + (Number(cfg.graceMs) || 40000) - Date.now())); })]); else await work;
  clearTimeout(hard); stopped = true; if (flying.size && !stats.partial) stats.partial = true;
  stats.left = queue.reduce((n, x) => n + x.list.length, 0) + flying.size;
  for (const e of stats.errors) for (const c of pack.cases) if (String(c.number) === String(e.number)) for (const l of c.links) if (l.stage === e.stage) stats.why.set(seenKey(c, l), e.err);
  stats.errors = stats.errors.slice(0, 20);
  if (aaEnabled()) logf(`API Assist (${AA.mode}): запросов ${AA.used}, ошибок ${AA.errors}${AA.lastError ? ' (последняя: ' + AA.lastError + ')' : ''}`); // v3.13
  // v3.43: копия — страница, ответившая уже после остановки, итог запуска не меняет
  const fix = v => v instanceof Map ? new Map(v) : v instanceof Set ? new Set(v) : Array.isArray(v) ? v.slice() : v;
  return { events: [...byId.values()], stats: Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, fix(v)])) };
}


// ── v3.28: текст акта, расписание судьи, поиск по фамилии (программа Ш) ─────────────
// v3.29 (Д-56): окно текстов — 30 дней от даты акта (тексты публикуют с задержкой)
const ACT_NOTEXT_RE = /текст[а-я]* (документа|акта|решения)? ?(ещё |пока )?не (опубликован|размещ)/i;
const ACT_TEXT_MAX = 30000, ACT_TEXT_DAYS = 30, ACT_TEXT_PER_CASE = 2, JD_PER_RUN = 3, JD_AHEAD_DAYS = 2, CS_MAX_SITES = 8, CS_PARALLEL = 4, CS_BUDGET_MS = 90000;
// ссылки на тексты актов страницы дела (ГАС «Правосудие»: …name_op=doc…): строка таблицы с датой → { date (ДД.ММ.ГГГГ), url }
function parseActLinks(html, baseUrl) {
  const out = [];
  for (const m of String(html || '').matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
    const tr = m[0], href = (tr.match(/href\s*=\s*["']([^"']*name_op=doc[^"']*)["']/i) || [])[1]; if (!href) continue;
    const dm = stripTags(tr).match(RE_DATE); if (!dm) continue;
    let url = ''; try { url = new URL(decodeEntities(href), baseUrl).href; } catch (e) { continue; }
    if (!sameCourtSite(url, baseUrl)) continue;
    out.push({ date: dm[1], url });
  }
  return out;
}
// текст акта со страницы: без разметки, абзацы — переводами строк, не длиннее ACT_TEXT_MAX
function actTextOf(html) {
  const t = String(html || '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<\/(p|div|tr|li|h\d)>|<br\s*\/?>/gi, '\n');
  return decodeEntities(t.replace(/<[^>]+>/g, ' ')).split('\n').map(x => x.replace(/[ \t ]+/g, ' ').trim()).filter(Boolean).join('\n').slice(0, ACT_TEXT_MAX);
}
// адрес списка дел, назначенных к слушанию, на дату (ГАС «Правосудие»)
function dayListUrl(caseUrl, iso) { try { const u = new URL(caseUrl), sn = /^\d{1,2}$/.test(u.searchParams.get('srv_num') || '') ? u.searchParams.get('srv_num') : '1'; const [y, m, d] = iso.split('-'); return u.origin + '/modules.php?name=sud_delo&srv_num=' + sn + '&H_date=' + d + '.' + m + '.' + y; } catch (e) { return ''; } }
const jdNorm = s => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^а-яa-z]/g, '');
const JD_NAME_RE = /^[А-ЯЁ][а-яё-]+\s+[А-ЯЁ]\.\s*[А-ЯЁ]\.?$/;
// v3.29 (Д-57): судья — фамилия и инициалы («Петрова Е. В.» и «Петрова Елена Викторовна» — одно лицо; «Петрова А. С.» — другое)
function jdKey(s) { const w = String(s || '').replace(/[ёЁ]/g, 'е').trim().split(/[\s.]+/).filter(Boolean); return { fam: jdNorm(w[0]), ini: w.slice(1, 3).map(x => x[0].toLowerCase()).join('') }; }
function jdSame(a, b) { return !!a.fam && a.fam === b.fam && (!a.ini || !b.ini || a.ini.startsWith(b.ini) || b.ini.startsWith(a.ini)); }
function catClean(s) { return String(s || '').split(/(?:^|[\s:;,(])(?:истец|ответчик|заявитель|должник|взыскатель|лицо|потерпевш|обвиняем|подсудим|третье|сторон)/i)[0].replace(/[А-ЯЁ][а-яё-]+\s+[А-ЯЁ]\.\s*([А-ЯЁ]\.?)?/g, '…').replace(/\s+/g, ' ').trim(); }
// строки списка дел на день: { time, no, cat, judge, room } — только строки с номером дела
function parseDayList(html) {
  const out = [];
  for (const cells of rowsOf(html)) {
    const joined = cells.join(' | '), no = (joined.match(/\b(\d{1,2}[а-яa-z]{0,2}-\d{1,6}\/\d{4}|[А-ЯA-Z]\d{2}-\d{1,7}\/\d{4})\b/i) || [])[1]; if (!no) continue;
    // v3.29 (Д-57): все ячейки вида «Фамилия И. О.» (судья и, в уголовных списках, лицо) — судья выбирается при сравнении
    const names = cells.map(x => String(x).trim()).filter(x => JD_NAME_RE.test(x)), tm = joined.match(RE_TIME), judge = names[names.length - 1] || '';
    // v3.29 (Д-51): первая ячейка — «№ п/п»; зал — ячейка «зал …» или число не в первой ячейке
    const room = (cells.find(x => /^(зал|каб)/i.test(String(x).trim())) || cells.slice(1).find(x => /^\d{1,4}$/.test(String(x).trim())) || '').trim();
    // v3.29 (недостаток 4): из «категории» убираются стороны чужих дел — они уходят в открытую часть сервера и на экран
    const cat = catClean((cells.filter(x => x && x.length > 12 && !RE_DATE.test(x) && !String(x).includes(no) && !names.includes(String(x).trim())).sort((a, b) => b.length - a.length)[0] || '')).slice(0, 160);
    out.push({ time: tm ? tm[0] : '', no, cat, judge: judge.trim(), room, names });
  }
  return out;
}
// событие «расписание судьи»: дела того же судьи (по фамилии) на дату, по времени
function judgeDayEvent(list, ctx) {
  const key = jdKey(ctx.judge), fam = key.fam; if (!fam || fam.length < 3) return null;
  const mine = list.filter(x => (x.names && x.names.length ? x.names : [x.judge]).some(nm => jdSame(jdKey(nm), key))).sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99')).slice(0, 60);
  if (!mine.length) return null;
  // v3.29 (Д-53): событие на каждое дело — у второго дела того же судьи в тот же день расписание тоже есть
  return { externalId: 'jd|' + hostOf(ctx.url) + '|' + ctx.date + '|' + fam + '|' + String(ctx.number || ctx.courtNo || ''), title: 'Расписание судьи ' + ctx.judge + ' на ' + ctx.date.split('-').reverse().join('.') + ': дел ' + mine.length, date: ctx.date,
    eventType: 'judgeday', courtNo: ctx.courtNo || '', judge: ctx.judge, source: 'Коллектор судов', crmNumber: ctx.number || '', court: ctx.court || '',
    raw: JSON.stringify({ judgeday: 1, date: ctx.date, list: mine.map(x => ({ t: x.time, n: x.no, c: x.cat, r: x.room })) }) };
}
// поиск по фамилии: windows-1251 в адресе (сайты ГАС «Правосудие» ждут эту кодировку)
function cp1251Url(s) {
  let out = '';
  for (const ch of String(s || '')) {
    const c = ch.charCodeAt(0);
    if (/[A-Za-z0-9\-_.]/.test(ch)) out += ch; else if (ch === ' ') out += '+';
    else if (c >= 0x410 && c <= 0x44f) out += '%' + (c - 0x410 + 0xC0).toString(16).toUpperCase();
    else if (c === 0x401) out += '%A8'; else if (c === 0x451) out += '%B8';
    else if (c < 128) out += '%' + c.toString(16).toUpperCase().padStart(2, '0');
  }
  return out;
}
// v3.57: сервера № 1 у суда может не быть — номера остальных стоят в ссылках страницы «Судебное делопроизводство»
const SDP_NO = /сервер СДП не найден/i;
const srvsOf = html => [...new Set([...String(html || '').matchAll(/srv_num=(\d)\b/g)].map(m => m[1]))].filter(x => x !== '1' && x !== '0');
const sdpMain = site => new URL(site).origin + '/modules.php?name=sud_delo';
// адрес поиска гражданских дел первой инстанции по участнику на сайте суда (параметры ГАС «Правосудие»)
function courtSearchUrl(site, name) {
  let o = ''; try { o = new URL(site).origin; } catch (e) { return ''; }
  return o + '/modules.php?name=sud_delo&srv_num=1&name_op=r&delo_id=1540005&case_type=0&new=0&delo_table=g1_case&G1_PARTS__NAMESS=' + cp1251Url(name);
}
// v3.49 (O-486): проверочный код вводит человек. cap — { id: номер картинки, code: что введено }; другое в адрес не попадает
const CAP_RE = /неверно указан проверочный код|captcha|провер(очн|яющ)\S* (код|числ)|код с картинки/i;
const CAP_BAD = /неверно указан проверочный код/i;
const capOf = v => { const id = String((v && v.id) || ''), code = String((v && v.code) || '').trim(); const ns = id.match(/^n-([ARB])([tc])-([0-9A-Za-z,_-]{8,200})$/), c = /^[0-9A-Za-zА-Яа-яЁё]{3,10}$/.test(code); return c && ns ? { id: ns[3], code, v: ns[1], tok: ns[2] === 't' } : c && /^[0-9A-Za-z,-]{8,128}$/.test(id) ? { id, code } : null; };
const capUrl = (url, cap) => (url && cap ? url + '&captcha=' + cp1251Url(cap.code) + (cap.tok ? '&captcha_token=' : '&captchaid=') + cap.id : url);
// картинка с формы поиска: { ok, img, id }; none — форма открылась, кода на ней нет
// v3.59: страницу формы сайт нового образца отдаёт из кэша, код с её картинки уже не действует. Сама форма сразу запрашивает новую — name_op=cpt_ref.
// → { img, token }; 'busy' — сайт не ответил; null — такого запроса на сайте нет
async function capFresh(form) {
  const u = new URL(form), srv = u.searchParams.get('srv_num') || '1', till = Date.now() + 40000;
  for (let i = 0; i < 3 && (!i || till - Date.now() > 8000); i++) {
    if (i) await sleep(Number(process.env.MC_PAUSE_MS) || 2000);
    let p; try { p = await fetchPageSmart(`${u.origin}/modules.php?name=sud_delo&name_op=cpt_ref&nc=1&srv_num=${srv}&_t=${Date.now()}`, Math.min(30000, Math.max(5000, till - Date.now()))); } catch (e) { continue; }
    if (courtBusy(p) || p.status === 429) continue;
    const t = decodeEntities(String(p.text || '')).replace(/\\\//g, '/'), img = (t.match(/"image"\s*:\s*"(data:image\/(?:png|jpe?g|gif);base64,[A-Za-z0-9+\/=]{20,200000})"/) || [])[1], token = (t.match(/"token"\s*:\s*"([0-9A-Za-z,_-]{8,200})"/) || [])[1];
    return img && token ? { img, token } : null;
  }
  return 'busy';
}
async function captchaForm(body) {
  const q = String(body.q || 'g1'), site = String(body.site || ''), t = Object.prototype.hasOwnProperty.call(US_TABLES, q) ? US_TABLES[q] : null;
  if (!t || !/^https:/.test(site) || hostKind(site) !== 'sudrf') return { ok: false, error: 'нет сайта суда *.sudrf.ru' };
  let url = `${new URL(site).origin}/modules.php?name=sud_delo&srv_num=${mcInt(body.srv, 9)}&name_op=sf&delo_id=${t[0]}`;
  try {
    let p = await fetchPageSmart(url, 30000);
    if (SDP_NO.test(p.text)) { const l = srvsOf((await fetchPageSmart(sdpMain(site), 30000)).text); if (l.length) { url = url.replace(/srv_num=\d/, 'srv_num=' + l[0]); p = await fetchPageSmart(url, 30000); } } if (courtBusy(p)) { await sleep(2000); p = await fetchPageSmart(url, 30000); }
    if (courtBusy(p)) return { ok: false, error: 'сайт суда временно не отвечает (перегружен) — повторите позже' }; if (p.status >= 400) return { ok: false, error: 'сайт не отдал страницу (HTTP ' + p.status + ')' };
    const tags = [...String(p.text || '').matchAll(/<(?:img|input)\b[^>]*>/gi)].map(m => m[0]), attr = (x, n) => decodeEntities(((x || '').match(new RegExp('\\b' + n + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i')) || []).slice(1).find(v => v !== undefined) || '');
    const ns = nsForm(p.text); if (ns && !ns.cap) return { ok: true, none: true, ver: COLLECTOR_VER };
    const id = ns ? ns.id : attr(tags.find(x => /^<input/i.test(x) && attr(x, 'name') === 'captchaid'), 'value'), m = tags.map(x => (/^<img/i.test(x) ? attr(x, 'src') : '')).map(x => x.match(/^data:\s*image\/(png|jpe?g|gif)\s*;\s*base64\s*,\s*([A-Za-z0-9+\/=\s]+)$/i)).find(Boolean);
    if (!id && !tags.some(x => /^<input/i.test(x) && attr(x, 'name') === 'captcha')) return /name=["']?(?:name_op|delo_id)\b/i.test(p.text) ? { ok: true, none: true, ver: COLLECTOR_VER } : { ok: false, error: 'форма поиска на сайте суда не распознана' };
    if (ns && /^n-[ARB]t-/.test(id)) {
      const f = await capFresh(url); if (f === 'busy') return { ok: false, error: 'сайт суда временно не отвечает (перегружен) — повторите позже' };
      if (f) return { ok: true, site: hostOf(site), q, id: id.slice(0, 5) + f.token, img: f.img, ver: COLLECTOR_VER };
    }
    const b64 = m ? m[2].replace(/\s/g, '') : ''; if (!b64 || b64.length > 200000 || !capOf({ id, code: '000' })) return { ok: false, error: 'картинка с кодом на сайте суда не распознана' };
    return { ok: true, site: hostOf(site), q, id, img: 'data:image/' + m[1].toLowerCase() + ';base64,' + b64, ver: COLLECTOR_VER };
  } catch (e) { return { ok: false, error: errText(e) }; }
}
// ── v3.54: поиск на сайте суда нового образца ───────────────────────────
// Вид производства — три числа (_deloId, _caseType, _new). A — областные суды с картотеками 1-й инстанции и апелляции под одним номером, R — районные
// того же вида, B — прежние номера картотек. Гражданские дела и КАС у A и R — одна картотека: различаются буквой «а» в номере
const NS_BASE = { g1: '1540005_0_0', p1: '1540005_0_0', u1: '1540006_0_0', adm: '1500001_0_0', m: '1610001_0_0', adm1: '1502001_0_0', adm2: '1513001_0_0', adm33: '2550001_0_0', g33: '5_0_2800001', p33: '5_0_2800001', u33: '4_0_2450001' };
const NS_KIND = { A: { ...NS_BASE, g2: '1540005_0_5', p2: '1540005_0_5', u2: '1540006_0_4' }, R: { ...NS_BASE, g2: '1540005_50520004_0', p2: '1540005_50520004_0', u2: '1540006_50780001_0' },
  B: { ...NS_BASE, p1: '41_0_0', g2: '5_0_5', p2: '42_0_0', u2: '4_0_4', p33: '43_0_0' } };
// признаки нового образца — в ссылках и в форме; у прежнего вида таких имён нет
const NS_RE = /[?&;]_deloId=|name\s*=\s*["']?(?:_deloId|captcha_token)\b/i;
const NS_MANY = 200;
const nsKas = no => /^\d{1,2}[а-я]?а-/i.test(String(no || '').trim());
const nsShared = (v, q) => { const k = NS_KIND[v] || {}, g = 'g' + q.slice(1), p = 'p' + q.slice(1); return /^[gp]/.test(q) && !!k[g] && k[g] === k[p]; };
// картотека ссылки: код q; на ссылках _new и _caseType бывают пустыми или нулём
function nsKindOf(u, no) {
  const [d, c, n] = ['_deloId', '_caseType', '_new'].map(k => u.searchParams.get(k) || '0'), a = nsKas(no);
  if (d === '1540005') return (a ? 'p' : 'g') + (n === '5' || c === '50520004' ? '2' : '1');
  if (d === '1540006') return n === '4' || c === '50780001' ? 'u2' : 'u1';
  if (d === '5' || d === '2800001') return (a ? 'p' : 'g') + (n === '2800001' || d === '2800001' || /^(4|8|88|44)г?а?-/i.test(String(no || '')) ? '33' : '2');
  if (d === '4' || d === '2450001') return n === '2450001' || d === '2450001' || /^(4|7|77|44)у-/i.test(String(no || '')) ? 'u33' : 'u2';
  return { '41': 'p1', '42': 'p2', '43': 'p33', '1500001': 'adm', '1502001': 'adm1', '1513001': 'adm2', '2550001': 'adm33', '1610001': 'm' }[d] || '';
}
// адрес карточки с прежними case_id и delo_id; номера карточки в адресе нет — число из её кода
function nsCard(url, no) {
  let u; try { u = new URL(url); } catch (e) { return url; }
  if (!u.searchParams.get('_deloId') || u.searchParams.get('case_id')) return url;
  const own = u.searchParams.get('_id') || '', code = u.searchParams.get('_uid') || '', q = nsKindOf(u, no), id = /^\d+$/.test(own) ? own : code ? String(parseInt(h8(code.toLowerCase()), 16)) : '';
  return id ? url + '&case_id=' + id + '&delo_id=' + (q ? US_TABLES[q][0] : u.searchParams.get('_deloId')) : url;
}
// форма поиска: { v, cap, id } — вид сайта, просит ли код, номер кода для ответа человека
function nsForm(html) {
  const t = String(html || ''); if (!NS_RE.test(t)) return null;
  const val = n => { const m = [...t.matchAll(/<input\b[^>]*>/gi)].map(x => x[0]).find(x => new RegExp('\\bname\\s*=\\s*["\']?' + n + '["\'\\s>]', 'i').test(x)); return m ? decodeEntities((m.match(/\bvalue\s*=\s*["']?([^"'\s>]*)/i) || [])[1] || '') : null; };
  const kinds = new Set([...t.matchAll(/<option\b[^>]*?["'\s=](\d+_\d+_\d+)["'\s>]/gi)].map(m => m[1])), tok = val('captcha_token'), old = val('captchaid');
  const v = kinds.has('1540005_0_5') ? 'A' : kinds.has('1540005_50520004_0') ? 'R' : kinds.has('5_0_5') ? 'B' : '';
  return { v, cap: tok !== null || old !== null || val('captcha') !== null, id: v && (tok || old) ? 'n-' + v + (tok ? 't' : 'c') + '-' + (tok || old) : '' };
}
// ask: { uid } | { no } | { name, from }; page и vn — листание
function nsUrl(site, v, q, ask, srv, page, vn) {
  let o = ''; try { o = new URL(site).origin; } catch (e) { return ''; }
  const head = `${o}/modules.php?name=sud_delo&srv_num=${srv || 1}&name_op=r${page > 1 ? '&_page=' + page + (vn ? '&vnkod=' + vn : '') : ''}`;
  // по УИД сайт ищет сразу во всех картотеках; строки чужой картотеки отсеиваются по ссылке
  if (ask.uid) return head + '&case__judicial_uidss=' + ask.uid;
  const k = (NS_KIND[v] || {})[q]; if (!k) return ''; const [d, c, n] = k.split('_');
  return `${head}&_deloId=${d}&case__case_type=${c}&_new=${n}` + (ask.no ? '&case__case_numberss=' + cp1251Url(ask.no) : `&${v === 'B' ? 'parts__namess' : 'part__namess'}=${cp1251Url(ask.name)}${ask.from ? '&case__entry_date1d=' + ask.from.split('-').reverse().join('.') : ''}`);
}
// вид сайта — по форме поиска; помнится час. get(url) → { text, … }
const NS_SEEN = new Map();
async function nsOf(site, srv, get) {
  const k = hostOf(site), was = NS_SEEN.get(k); if (was && Date.now() - was.at < 36e5) return was.f;
  const p = await get(`${new URL(site).origin}/modules.php?name=sud_delo&srv_num=${srv || 1}&name_op=sf`), f = nsForm(p.text); if (f && f.v) NS_SEEN.set(k, { at: Date.now(), f });
  return f && f.v ? f : null;
}
const totalOf = html => { const m = stripTags(html).replace(/&nbsp;/g, ' ').match(/Всего по запросу найдено\D{0,12}(\d+)/i); return m ? Number(m[1]) : -1; };
// строки результатов поиска: { no, date, info, url }
function parseSearchResults(html, baseUrl) {
  const out = [];
  for (const m of String(html || '').matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
    const tr = m[0], text = stripTags(tr), no = (text.match(/\b(\d{1,2}[а-яa-z]{0,2}-\d{1,6}\/\d{4}|[А-ЯA-Z]\d{2}-\d{1,7}\/\d{4})\b/i) || [])[1]; if (!no) continue;
    const href = (tr.match(/href\s*=\s*["']([^"']*name_op=case[^"']*)["']/i) || [])[1]; let url = '';
    if (href) { try { url = new URL(decodeEntities(href), baseUrl).href; url = sameCourtSite(url, baseUrl) ? nsCard(url, no) : ''; } catch (e) { url = ''; } }
    const dm = text.match(RE_DATE);
    const who = stripTags(([...tr.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)][2] || [])[1] || '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600);
    out.push({ no, date: dm ? dm[1] : '', info: text.replace(no, '').replace(/\s+/g, ' ').trim().slice(0, 300), who, url });
  }
  return out.slice(0, 50);
}
async function courtSearch(body) {
  const name = String(body.name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (name.length < 3 || !/^[А-Яа-яЁё\- ]+$/.test(name)) return { ok: false, error: 'фамилия — русскими буквами, от 3 знаков' };
  const sites = [...new Set((Array.isArray(body.sites) ? body.sites : []).map(String))].filter(u => hostKind(u) === 'sudrf').slice(0, CS_MAX_SITES);
  if (!sites.length) return { ok: false, error: 'нет сайтов судов ГАС «Правосудие» (*.sudrf.ru)' };
  // v3.29 (Д-56): суды — разные сайты, опрашиваются до CS_PARALLEL одновременно, с повтором по http и общим бюджетом CS_BUDGET_MS
  // (программа ждёт ответа 200 с); не успели — названы в ошибках
  const caps = body.caps && typeof body.caps === 'object' ? body.caps : {};
  const results = [], errors = [], started = Date.now(), budget = Number(process.env.CS_BUDGET_MS) || CS_BUDGET_MS, queue = sites.slice();
  async function worker() {
    while (queue.length) {
      const site = queue.shift(), left = budget - (Date.now() - started);
      if (left < 3000) { errors.push({ site, err: 'не опрошен — время поиска истекло, повторите для этого суда' }); continue; }
      const url = capUrl(courtSearchUrl(site, name), Object.prototype.hasOwnProperty.call(caps, hostOf(site)) ? capOf(caps[hostOf(site)]) : null);
      try { const scap = Object.prototype.hasOwnProperty.call(caps, hostOf(site)) ? capOf(caps[hostOf(site)]) : null;
        let r = await fetchPageSmart(scap && scap.v ? capUrl(nsUrl(site, scap.v, 'g1', { name }, 1), scap) : url, Math.min(20000, left));
        if (!(scap && scap.v) && NS_RE.test(r.text)) { const f = await nsOf(site, 1, u => fetchPageSmart(u, Math.min(20000, left))); if (!f) { errors.push({ site, err: 'страница не распознана' }); continue; } if (f.cap) { errors.push({ site, err: 'сайт просит код с картинки', cap: true }); continue; } r = await fetchPageSmart(nsUrl(site, f.v, 'g1', { name }, 1), Math.min(20000, left)); }
        const pages = [r], one = scap || NS_RE.test(r.text) ? [] : srvsOf(SDP_NO.test(r.text) ? (await fetchPageSmart(sdpMain(site), Math.min(20000, left))).text : r.text).slice(0, 3);
        if (one.length && SDP_NO.test(r.text)) pages.pop();
        for (const n of one) { const rest = budget - (Date.now() - started); if (rest < 3000) { errors.push({ site, err: 'не опрошен — время поиска истекло, повторите для этого суда' }); break; } pages.push(await fetchPageSmart(url.replace('srv_num=1&', 'srv_num=' + n + '&'), Math.min(20000, rest))); }
        for (const r of pages) {
        const blocked = pageBlocked(r.text);
        // мелочь 12: страница капчи приходит с кодом 200 — так и сказано
        if (r.status >= 400 || blocked) { errors.push({ site, err: blocked ? 'похоже на капчу/блокировку' : 'сайт не отдал страницу (HTTP ' + r.status + ')' }); continue; }
        if (courtBusy(r)) { errors.push({ site, err: 'сайт суда временно не отвечает (перегружен) — повторите позже' }); continue; }
        const found = parseSearchResults(r.text, r.url || url);
        if (!found.length && (CAP_BAD.test(r.text) || !/данных по запросу не (обнаружено|найдено)/i.test(stripTags(r.text)))) { const c = CAP_RE.test(r.text); errors.push({ site, err: c ? 'сайт просит код с картинки' : 'страница не распознана', ...(c ? { cap: true } : {}) }); continue; }
        for (const x of found) results.push(Object.assign({ site: new URL(site).hostname }, x)); } }
      catch (e) { errors.push({ site, err: errText(e) }); }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CS_PARALLEL, sites.length) }, () => worker()));
  return { ok: true, name, results: results.slice(0, 200), errors, ver: COLLECTOR_VER };
}

// v3.36 (O-292): дело в вышестоящем суде по УИД. Картотека — по коду: номер раздела сайта (delo_id) и таблица
const US_TABLES = { g2: [5, 'g2_case'], g33: [2800001, 'g33_case'], u2: [4, 'u2_case'], u33: [2450001, 'u33_case'], p2: [42, 'p2_case'], p33: [43, 'p33_case'], adm1: [1502001, 'adm1_case'], adm2: [1513001, 'adm2_case'], adm33: [2550001, 'adm33_case'],
  // v3.44 (O-368): первая инстанция; третье значение — new в адресе
  g1: [1540005, 'g1_case', 0], p1: [41, 'p1_case', 0], u1: [1540006, 'u1_case', 0], adm: [1500001, 'adm_case', 0],
  // v3.45 (O-380): производство по материалам, гражданские и КАС
  m: [1610001, 'm_case', 0] };
const US_UID = /^\d{2}[A-Z]{2}\d{4}-\d{2}-\d{4}-\d{6}-\d{2}$/;
const US_MAX = 6, US_BUDGET_MS = 110000;
// v3.51: no — поиск по номеру дела вместо УИД; только картотеки первой инстанции
// v3.63 (O-506): adm1 — жалоба на постановление по КоАП в районном суде
const US_NO_Q = ['g1', 'p1', 'u1', 'adm', 'adm1'], US_NO = /^\d{1,2}[а-я]?-\d{1,6}\/\d{4}$/i;
function uidSearchUrl(site, q, uid, srv, no) {
  const t = US_TABLES[q]; let o = ''; try { o = new URL(site).origin; } catch (e) { return ''; }
  return t ? `${o}/modules.php?name=sud_delo&srv_num=${srv || 1}&name_op=r&delo_id=${t[0]}&case_type=0&new=${t.length > 2 ? t[2] : t[0]}&delo_table=${t[1]}&${t[1]}${no ? '__CASE_NUMBERSS=' + cp1251Url(no) : '__JUDICIAL_UIDSS=' + uid}` : '';
}
// found — строки с делами; none — сайт сам ответил «не обнаружено»; captcha — просит проверочный код; иначе страница не распознана
function uidSearchPage(html, url, q) {
  const rows = [], many = totalOf(html); let other = false;
  // v3.54: сотни дел в ответ на один УИД или номер — сайт условие не принял, это не находка
  if (many > NS_MANY) return { rows, state: 'unknown' };
  for (const x of parseSearchResults(html, url)) {
    if (!x.url || rows.some(y => y.url === x.url)) continue;
    // v3.54: по УИД сайт нового образца отдаёт дела всех картотек
    if (q && /[?&]_deloId=/.test(x.url) && nsKindOf(new URL(x.url), x.no) !== q) { other = true; continue; }
    // «8Г-38183/2026 [88-33544/2026]»: номер дела в кассации — в скобках, первый — номер жалобы
    const br = x.info.match(/\[\s*([^\]\s]{3,30})\s*\]/);
    rows.push({ no: br ? br[1] : x.no, claim: br ? x.no : '', date: x.date, info: x.info.replace(/\[[^\]]*\]/, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300), who: x.who, url: x.url });
  }
  const t = stripTags(html);
  return { rows, state: rows.length ? 'found' : other ? 'none' : CAP_BAD.test(html) ? 'captcha' : /данных по запросу не (обнаружено|найдено)/i.test(t) ? 'none' : /captcha|провер(очн|яющ)\S* (код|числ)|код с картинки/i.test(html) || pageBlocked(html) ? 'captcha' : 'unknown' };
}
// v3.50 (O-487): апелляция на портале судов Москвы. none — портал сам ответил, что записей нет, или прочитан весь список и жалоб в нём нет.
// part — прочитано не всё или попалось незнакомое; sure — искомый УИД стоит в своём поле карточки; vid — вид дела по разделу портала;
// priv — в карточке частная жалоба. Без них программа сама в дело ничего не пишет (аудит 643).
const MOS_UID_CARDS = 4, MOS_UID_PAGES = 4;
// v3.58: first-civil, first-admin — дела, которые Мосгорсуд рассматривает по первой инстанции
const MOS_UP = /^(appeal|board|review)/, MOS_LOW = /^(first-)?(civil|criminal|admin|kas|claim|material)(-|$)/;
// само дело первой инстанции: исполнение (civil-exec), материалы и заявления (claim-…) — не оно
const MOS_I1 = /^(first-)?(civil|criminal|admin|kas)$/;
// вид дела первой инстанции: «admin» районного суда — КоАП (05-), «first-admin» Мосгорсуда — КАС (3а-)
const mosVid1 = k => (/criminal/.test(k) ? 'Уголовное' : /civil/.test(k) ? 'Гражданское' : /kas|^first-admin/.test(k) ? 'КАС' : k === 'admin' ? 'КоАП' : '');
// суд в адресе «https://mos-gorsud.ru/rs/tverskoj/» — как его называет поиск портала; '' — адрес не суда
const mosAlias = s => { const m = String(s || '').match(/^https:\/\/mos-gorsud\.ru\/(?:(mgs)|rs\/([a-z]{3,30}))\/?$/); return m ? m[1] || m[2] : ''; };
// портал пишет «02-0005/2026», в деле бывает «2-5/2026» — это один номер
const mosNoKey = s => String(s || '').replace(/\s+/g, '').toLowerCase().replace(/^0+(?=\d)/, '').replace(/-0+(?=\d)/, '-');
const mosVid = k => (/criminal/.test(k) ? 'Уголовное' : /civil/.test(k) ? 'Гражданское' : /kas/.test(k) ? 'КАС' : /^review/.test(k) ? 'КоАП' : '');
// v3.58: first — { no, alias }: дело первой инстанции; номер есть — ищется по суду и номеру, нет — по УИД
async function mosUidSearch(uid, left, first) {
  const byNo = first && first.no ? first.no : '';
  const open = MOS_SITE + '/search?formType=fullForm' + (byNo ? '&courtAlias=' + first.alias + '&caseNumber=' + encodeURIComponent(byNo) : '&uid=' + uid), r = { inst: first ? 'i1' : 'ap', site: 'mos-gorsud.ru', q: 'mos', state: '', rows: [], part: false, open, ...(byNo ? { no: byNo } : {}) };
  const get = async u => { for (let i = 0; ; i++) { if (left() < 3000) throw new Error('время поиска истекло'); const p = await fetchPageSmart(u, Math.min(45000, left())); if (!courtBusy(p) && p.status !== 429) { if (p.status >= 400) throw new Error('сайт не отдал страницу (HTTP ' + p.status + ')'); return p; } if (i >= 2) throw new Error('сайт суда временно не отвечает (перегружен) — повторите позже'); await sleep(Math.min(2000 + i * 2000, Math.max(0, left()))); } };
  try {
    const all = []; let full = false;
    for (let page = 1; page <= MOS_UID_PAGES; page++) {
      let p; try { p = await get(open + (page > 1 ? '&page=' + page : '')); } catch (e) { if (!all.length) throw e; break; }
      const m = mosCasesPage(p.text, p.url || open, page);
      if (m.state === 'none' && page === 1) { r.state = 'none'; return r; }
      if (m.state !== 'found') { if (!all.length) { r.state = m.state; if (m.state === 'unknown') r.err = 'страница не распознана'; return r; } break; }
      all.push(...m.rows.filter(x => !all.some(y => y.id === x.id))); if (m.bad) break; if (!m.next) { full = m.total >= 0 && all.length >= m.total; break; }
    }
    // жалобы и дела вышестоящей инстанции; остальное — первая инстанция и материалы; незнакомый раздел — список не полон
    if (all.some(x => !MOS_UP.test(x.kind) && !MOS_LOW.test(x.kind))) full = false;
    let cards = 0;
    // по номеру портал ищет и похожие: берётся тот же номер того же суда; прежний номер дела портал показывает рядом с новым
    const mine = x => !byNo || ([x.no].concat(x.also || []).some(n => mosNoKey(n) === mosNoKey(byNo)) && new URL(x.url).pathname.startsWith(first.alias === 'mgs' ? '/mgs/' : '/rs/' + first.alias + '/'));
    for (const x of all.filter(x => (first ? MOS_I1 : MOS_UP).test(x.kind) && mine(x))) {
      let date = '', sure = false, priv = false;
      if (cards < MOS_UID_CARDS) { cards++; try { const c = await get(x.url), text = mcText(visibleHtml(c.text)), own = (text.match(/Уникальный идентификатор дела\s*:?\s*(\d{2}[A-Z]{2}\d{4}-\d{2}-\d{4}-\d{6}-\d{2})/i) || [])[1] || '';
        // портал искал по УИД, а в карточке — другой: не наше дело и не «дела нет»
        if (!byNo && own && own.toUpperCase() !== uid) { full = false; continue; }
        sure = !!own; priv = !first && /частная жалоба/i.test(text); date = (text.match(/Дата поступления[а-яё ]{0,60}:?\s*(\d{2}\.\d{2}\.\d{4})/i) || (first && text.match(/Дата регистрации\s*:?\s*(\d{2}\.\d{2}\.\d{4})/i)) || [])[1] || ''; } catch (e) { /* без даты и УИД: программа спросит */ } }
      r.rows.push({ no: x.no, claim: '', date, sure, priv, vid: first ? mosVid1(x.kind) : mosVid(x.kind), ...(first ? { who: x.sides.join(' ').slice(0, 600) } : {}), info: [x.court, x.cat, priv ? 'частная жалоба' : ''].filter(Boolean).join('; ').slice(0, 300), url: x.url });
    }
    r.part = !full; r.state = r.rows.length ? 'found' : full ? 'none' : 'error'; if (r.state === 'error') r.err = 'список дел прочитан не полностью';
  } catch (e) { r.state = 'error'; r.rows = []; r.err = errText(e); }
  return r;
}
async function uidSearch(body) {
  const uid = String(body.uid || '').trim().toUpperCase();
  const noOf = x => (x && x.no !== undefined ? String(x.no).replace(/\s+/g, '') : ''), sure = US_UID.test(uid);
  if (!sure && !(Array.isArray(body.items) && body.items.some(noOf))) return { ok: false, error: 'УИД не распознан' };
  const items = (Array.isArray(body.items) ? body.items : []).filter(x => x && x.q === 'pskov' ? x.inst === 'i1' && /^https:\/\/mirsud\.pskov\.ru\/$/.test(String(x.site)) && (noOf(x) ? PSK_NO.test(noOf(x)) : sure) : x && (noOf(x) ? (US_NO_Q.includes(x.q) || (x.q === 'mos' && x.inst === 'i1' && !!mosAlias(x.site))) && US_NO.test(noOf(x)) : sure) && (x.q === 'mos' ? (x.inst === 'ap' || x.inst === 'i1') && hostOf(x.site) === 'mos-gorsud.ru' : Object.prototype.hasOwnProperty.call(US_TABLES, x.q) && hostKind(String(x.site || '')) === 'sudrf') && /^https:/.test(String(x.site))).slice(0, US_MAX);
  if (!items.length) return { ok: false, error: 'нет судов для поиска' };
  const started = Date.now();
  const out = await Promise.all(items.map(async it => {
    if (it.q === 'pskov') return pskSearch(uid, noOf(it), String(it.vid || ''), () => US_BUDGET_MS - (Date.now() - started));
    if (it.q === 'mos') return mosUidSearch(uid, () => US_BUDGET_MS - (Date.now() - started), it.inst === 'i1' ? { no: noOf(it), alias: mosAlias(it.site) } : null);
    const r = { inst: String(it.inst || '').slice(0, 10), site: hostOf(it.site), q: it.q, state: '', rows: [], open: uidSearchUrl(it.site, it.q, uid, 1, noOf(it)), ...(noOf(it) ? { no: noOf(it) } : {}) };
    try {
      const cap = capOf(it.cap), what = noOf(it) ? { no: noOf(it) } : { uid }; let nv = cap && cap.v ? cap.v : '';
      const ask = async (srv, at) => { const url = at || capUrl(nv ? nsUrl(it.site, nv, it.q, what, srv) : uidSearchUrl(it.site, it.q, uid, srv, noOf(it)), cap), left = US_BUDGET_MS - (Date.now() - started); if (left < 3000) throw new Error('время поиска истекло');
        let p = await fetchPageSmart(url, Math.min(45000, left));
        // v3.39: перегруженный сервер — ещё до двух попыток в пределах общего времени
        for (let i = 0; i < 2 && courtBusy(p); i++) { const pause = 2000 + i * 2000; if (US_BUDGET_MS - (Date.now() - started) < pause + 3000) break; await sleep(pause); p = await fetchPageSmart(url, Math.min(45000, US_BUDGET_MS - (Date.now() - started))); }
        if (courtBusy(p)) throw new Error('сайт суда временно не отвечает (перегружен) — повторите позже'); if (p.status >= 400) throw new Error('сайт не отдал страницу (HTTP ' + p.status + ')'); return { p, m: uidSearchPage(p.text, p.url || url, it.q) }; };
      let a = await ask(1);
      // v3.54: ответ сайта нового образца на прежний запрос — не ответ: вид сайта узнаётся по форме, запрос повторяется
      if (!nv && NS_RE.test(a.p.text)) { const f = await nsOf(it.site, 1, async u => { const left = US_BUDGET_MS - (Date.now() - started); if (left < 3000) throw new Error('время поиска истекло'); return fetchPageSmart(u, Math.min(45000, left)); });
        if (!f) throw new Error('форма поиска на сайте суда не распознана'); nv = f.v; if (f.cap) a = { p: { text: '' }, m: { state: 'captcha', rows: [] } }; else a = await ask(1); }
      if (SDP_NO.test(a.p.text)) { a = await ask(1, sdpMain(it.site)); const l = srvsOf(a.p.text); a.m = { state: l.length ? 'none' : 'unknown', rows: [] }; if (l.length) r.open = uidSearchUrl(it.site, it.q, uid, l[0], noOf(it)) || r.open; }
      if (nv) r.open = nsUrl(it.site, nv, it.q, what, 1) || r.open; r.state = a.m.state; r.rows = a.m.rows;
      // у части судов картотека на нескольких серверах: номера — в ссылках той же страницы
      if (r.state !== 'found') for (const srv of [...new Set([...String(a.p.text).matchAll(/srv_num=(\d)\b/g)].map(m => m[1]))].filter(x => x !== '1' && x !== '0').slice(0, 2)) { const b = await ask(Number(srv)); if (b.m.state === 'found') { r.state = 'found'; r.rows = b.m.rows; break; } if (b.m.state !== 'none' && r.state === 'none') r.state = b.m.state; }
    } catch (e) { r.state = 'error'; r.err = errText(e); }
    r.rows = r.rows.slice(0, 20);
    return r;
  }));
  return { ok: true, uid, results: out, ver: COLLECTOR_VER };
}

// ── v3.48 (O-485): опубликованные судебные акты ────────────────────────
const AKT_MAX = 200000, AKT_FILE_MAX = 400000, AKT_BASE_DAYS = 30, AKT_FILES = 5;
const AKT_MON = ['январ', 'феврал', 'март', 'апрел', 'ма', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр'];
const AKT_NOTEXT_RE = /текст[а-я]*\s+(?:[а-яё]+\s+){0,3}не\s+(?:опубликован|размещ|подлежит)/i;
// только буквы: «Р Е Ш Е Н И Е» и «РЕШЕНИЕ» — одно слово
const aktLetters = s => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^а-я]/g, '');
const AKT_HEAD_RE = /^(именемроссийскойфедерации)?(апелляционн|кассационн|заочн|дополнительн|частн)?(?:ое|ый)?(решение|определение|постановление|приговор|судебныйприказ)(именемроссийскойфедерации|суда(?:апелляционной|кассационной)инстанции|поделуобадминистративномправонарушении|оназначенииадминистративногонаказания|опрекращениипроизводстваподелу\S{0,40}|ожалобе\S{0,60}|пожалобе\S{0,60}|поделу\S{0,20})?$/;
const AKT_NOUN = { 'решение': 'Решение', 'определение': 'Определение', 'постановление': 'Постановление', 'приговор': 'Приговор', 'судебныйприказ': 'Судебный приказ' };
// текст блока: абзацы — строками; перенос строки внутри разметки — пробел, а не новый абзац
function aktText(html) {
  const t = String(html || '').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|title|head)\b[\s\S]*?<\/\1\s*>/gi, ' ').replace(/\s+/g, ' ').replace(/<br\s*\/?>|<\/?(?:p|div|tr|li|h\d|table|ul|ol|blockquote|pre)\b[^>]*>/gi, '\n').replace(/<\/t[dh]\s*>/gi, ' ');
  return decodeEntities(t.replace(/<\/?[a-z!][^>]*>/gi, '')).split('\n').map(x => x.replace(/[\s ]+/g, ' ').trim()).filter(Boolean).join('\n');
}
// блоки вкладки «Судебные акты»: [{ label, html }]; конец блока — конец вложенного документа (если он в блоке начат: </body> самой страницы — не он), иначе — парный </div>
function aktBlocks(html) {
  const h = String(html || ''), at = [...h.matchAll(/<div\b[^>]*\bid\s*=\s*["']?(?:cont_doc|tab_content_Document)(\d+)["']?[^>]*>/gi)], out = [];
  at.forEach((m, i) => {
    const from = m.index + m[0].length, seg = h.slice(from, i + 1 < at.length ? at[i + 1].index : h.length), b = /<body\b/i.test(seg.slice(0, Math.max(0, seg.search(/<\/body\s*>/i)))) ? seg.search(/<\/body\s*>/i) : -1; let end = b;
    if (b < 0) { let dep = 1, x; const re = /<(\/?)div\b[^>]*>/gi; while (dep && (x = re.exec(seg))) { dep += x[1] ? -1 : 1; if (!dep) end = x.index; } }
    const li = h.match(new RegExp('<li\\b[^>]*\\bid\\s*=\\s*["\']?(?:tab_doc|tab_id_Document)' + m[1] + '["\']?[^>]*>([\\s\\S]*?)</li>', 'i')), lab = li ? (stripTags(li[1]).match(/\(([^)]{3,60})\)/) || [])[1] || '' : '';
    out.push({ label: lab, html: end < 0 ? '' : seg.slice(0, end) });
  });
  return out;
}
// вид акта — по заголовку самого текста; нет заголовка — по подписи вкладки («Решения» → «Решение»)
function aktKind(text, label) {
  for (const line of String(text || '').split('\n').slice(0, 40)) {
    if (line.length > 140) continue; const m = aktLetters(line).match(AKT_HEAD_RE); if (!m) continue;
    const noun = AKT_NOUN[m[3]], adj = m[2] && m[3] !== 'судебныйприказ' ? m[2][0].toUpperCase() + m[2].slice(1) + (m[3] === 'приговор' ? 'ый' : 'ое') : ''; return adj ? adj + ' ' + noun.toLowerCase() : noun;
  }
  const l = aktLetters(label), k = [['судебныйприказ', /приказ/], ['решение', /решени/], ['определение', /определени/], ['постановление', /постановлени/], ['приговор', /приговор/]].find(x => x[1].test(l));
  return k ? AKT_NOUN[k[0]] : 'Судебный акт';
}
function aktDates(text) {
  const out = [];
  for (const m of String(text || '').slice(0, 2500).matchAll(/(\d{1,2})[»"\s]+(январ|феврал|март|апрел|ма|июн|июл|август|сентябр|октябр|ноябр|декабр)[а-я]{1,2}\s+(\d{4})|(\d{1,2}\.\d{1,2}\.\d{4})/gi)) {
    const iso = m[4] ? isoOf(m[4]) : m[3] + '-' + String(AKT_MON.indexOf(m[2].toLowerCase()) + 1).padStart(2, '0') + '-' + m[1].padStart(2, '0');
    if (/^(19|20)\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(iso || '')) out.push(iso);
  }
  return out;
}
// только резолютивная часть: так названа в начале текста или в коротком тексте есть «решил», а «установил» нет
function aktPart(text, kind) {
  if (/приказ/i.test(kind)) return false; const t = String(text || ''); if (/резолютивн\S* част/i.test(t.slice(0, 500))) return true;
  const l = aktLetters(t); return t.length < 5000 && /решил|определил|постановил|приговорил/.test(l) && !/установил|мотивировочн/.test(l);
}
// акты страницы: [{ kind, part, date, text, len } | { kind, part, date, file: адрес }]
function aktList(html, site, url, card, today) {
  const out = [];
  if (site === 'mos') {
    for (const m of String(html || '').matchAll(/<tr\b[\s\S]*?<\/tr>/gi)) {
      const href = (m[0].match(/href\s*=\s*["']([^"']*\/docs\/content\/[^"']+)["']/i) || [])[1]; if (!href) continue;
      const td = [...m[0].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(x => stripTags(x[1])), dm = (td[0] || '').match(RE_DATE); let u = ''; try { u = new URL(decodeEntities(href), url).href; } catch (e) { continue; }
      if (!dm || hostKind(u) !== 'mos' || !sameCourtSite(url, u)) continue;
      const lab = norm(td[1] || '') || 'Судебный акт', name = /[а-яё]/.test(lab) ? lab : lab[0] + lab.slice(1).toLowerCase();
      out.push({ kind: name.slice(0, 120), part: /резолютивн/i.test(lab), date: isoOf(dm[1]), file: u });
    }
    return out;
  }
  const blocks = aktBlocks(html), done = card && card.decided || '';
  for (const b of blocks) {
    const text = aktText(b.html); if (text.length < 200 || AKT_NOTEXT_RE.test(text.slice(0, 600)) || !/[а-яё]{4}/i.test(text)) continue;
    const kind = aktKind(text, b.label), ds = aktDates(text).filter(x => !today || x <= today);
    out.push({ kind, part: aktPart(text, kind), date: ds.includes(done) ? done : ds[0] || done || '', text: text.slice(0, AKT_MAX), len: text.length });
  }
  return out;
}
const aktExt = b => { const h = b.subarray(0, 5).toString('latin1'); return b.length > 8 && b.readUInt32BE(0) === 0xD0CF11E0 ? 'doc' : h.startsWith('PK\x03\x04') ? 'docx' : h === '%PDF-' ? 'pdf' : h === '{\\rtf' ? 'rtf' : ''; };
// какой акт просит программа: дата, вид и номер из его externalId, без отметок рассмотрения
const aktWant = id => (String(id || '').replace(/\|[cnp]:[^|]*/g, '').match(/([^|]*\|-\|akt:.*)$/) || [])[1] || '';
// карточка на сайте суда — в ключе события: у двух судов совпадают и номер дела, и дата, и вид акта
const aktCard = url => { try { const u = new URL(url); return h8(u.hostname + '/' + (u.searchParams.get('case_id') || u.searchParams.get('case_uid') || u.searchParams.get('_uid') || u.searchParams.get('_id') || (hostIn(u.hostname, 'mirsud.pskov.ru') ? u.pathname + '?' + (u.searchParams.get('id') || '') : u.pathname))).slice(0, 8); } catch (e) { return ''; } };
// события acttext. o.known — что уже было на этой ссылке ({ ключ: { h, f, b } }); нет — первое чтение. o.hand — чтение по кнопке: все акты;
// o.want — акт, у которого нужен текст, o.wantH — его отпечаток. Прежний акт узнаётся по содержанию, а не по месту на странице: суд добавил акт того же
// дня или в карточке появилась дата — ключ прежнего не меняется. Акт, пропавший со страницы, из памяти не уходит. Ответ: { events, known, errors }
async function aktEvents(list, ctx, o) {
  const today = todayISO(), known = {}, events = [], no = ctx.courtNo || '', from = shiftISO(today, -AKT_BASE_DAYS); let errors = 0, files = 0;
  const byH = new Map(o.hand ? (o.want && o.wantH ? [[o.wantH, o.want.replace('|-|akt:', '|')]] : []) : Object.entries(o.known || {}).map(([k, v]) => [v.h, k])), taken = new Set(), keys = new Map();
  for (const a of list) { const k = byH.get(h8(a.file || a.text)); if (k && !taken.has(k)) { taken.add(k); keys.set(a, k); } }
  for (const a of list) if (!keys.has(a)) { const k0 = (a.date || '-') + '|' + a.kind.toLowerCase().replace(/[^а-яёa-z0-9]+/g, '-').slice(0, 60) + (a.part ? '|рез' : ''); let k = k0, n = 2; while (taken.has(k)) k = k0 + '|' + n++; taken.add(k); keys.set(a, k); }
  // файлов больше, чем за один раз, — каждый обход начинает с другого: недоступные не загораживают остальные
  const turn = !o.hand && list.filter(a => a.file).length > AKT_FILES ? Math.floor(Date.now() / 36e5) % list.length : 0;
  for (const a of list.slice(turn).concat(list.slice(0, turn))) {
    const key = keys.get(a), was = o.known && o.known[key], h = h8(a.file || a.text), base = !!o.hand || !!(o.wk && was && was.b), first = (was && was.f) || today, ext = key.replace('|', '|-|akt:'), full = o.hand ? o.want === ext : !base;
    if (was && was.h === h) { known[key] = was; continue; }
    // первое чтение: давние акты запоминаются, свежие приходят; дело, которое проверяется раз в неделю, завершено — его прежние акты не присылаются вовсе
    if (!o.hand && !o.known && (o.wk || !a.date || a.date < from)) { known[key] = { h, f: first, b: 1 }; continue; }
    const info = { st: ctx.stage || '', url: ctx.url || '', kind: a.kind, first, h, ...(ctx.pageNo ? { no: ctx.pageNo } : {}), ...(ctx.pageUid ? { pu: 1 } : {}), ...(a.part ? { part: 1 } : {}), ...(base ? { base: 1 } : {}), ...(a.date ? {} : { nodate: 1 }), ...(a.len ? { len: a.len } : {}) }, add = {};
    if (full && a.file) {
      const lost = why => { errors++; if (o.logf) o.logf(`   файл акта ${a.date}: ${why}`); if (was) known[key] = was; };
      if (files >= AKT_FILES) { lost('за один раз — не больше ' + AKT_FILES + ' файлов, остальные — при следующем обходе'); continue; } files++;
      let r = null; try { await sleep(o.pause || 0); r = await fetchPage(a.file, o.timeoutMs, true); } catch (e) { lost(errText(e)); continue; }
      const x = r.status < 400 && r.buf ? aktExt(r.buf) : ''; if (!x) { lost('сайт не отдал файл (HTTP ' + r.status + ')'); continue; }
      info.file = x; info.size = r.buf.length; if (r.buf.length <= AKT_FILE_MAX) add.actFile = r.buf.toString('base64'); else info.big = 1;
    } else if (full) add.actText = a.text;
    known[key] = { h, f: first, ...(base ? { b: 1 } : {}) };
    events.push({ externalId: `sud|${no || ctx.number || ctx.url}|${ext}|c:${aktCard(ctx.url)}`, title: `Опубликован судебный акт: ${a.kind}${a.part ? ' (резолютивная часть)' : ''}${a.date ? ' от ' + a.date.split('-').reverse().join('.') : ''}`, date: a.date || first, eventType: 'acttext',
      courtNo: no, caseUid: ctx.uid || '', judge: ctx.judge || '', source: 'Коллектор судов', crmNumber: ctx.number || '', court: ctx.court || '', raw: JSON.stringify(info), ...add });
  }
  for (const [k, v] of Object.entries(o.known || {})) if (!known[k]) known[k] = v;
  return { events, known, errors };
}

// ── v3.47 (O-483): «Найти мои дела» ────────────────────────────────────
// Поле фамилии в поиске каждой картотеки; в уголовных (u1, u2) сайт ищет только подсудимого — их спрашивают по доверителю, не по адвокату
const MC_NAME = { g1: 'G1_PARTS__NAMESS', p1: 'P1_PARTS__NAMESS', adm: 'adm_parts__NAMESS', g2: 'G2_PARTS__NAMESS', u1: 'U1_DEFENDANT__NAMESS', u2: 'U2_DEFENDANT__NAMESS',
  // апелляция по КАС и КоАП, кассация: поля прочитаны из форм поиска областного и кассационного судов 27.12.2026
  p2: 'P2_PARTS__NAMESS', adm1: 'adm1_parts__NAMESS', adm2: 'adm2_parts__NAMESS', g33: 'G33_PARTS__NAMESS', p33: 'P33_PARTS__NAMESS', adm33: 'ADM33_PARTS__NAMESS' };
const MC_MAX = 8, MC_PARALLEL = 4, MC_BUDGET_MS = 110000, MC_PAGE_MS = 45000, MC_PAGES = 40;
const mcInt = (v, max) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= max ? n : 1; };
function myCasesUrl(site, q, name, from, srv, page, vn) {
  const t = US_TABLES[q]; let o = ''; try { o = new URL(site).origin; } catch (e) { return ''; } if (!t || !MC_NAME[q]) return '';
  return `${o}/modules.php?name=sud_delo&srv_num=${srv || 1}&name_op=r${page > 1 ? '&page=' + page + (vn ? '&vnkod=' + vn : '') : ''}&delo_id=${t[0]}&case_type=0&new=${t.length > 2 ? t[2] : t[0]}&delo_table=${t[1]}&${MC_NAME[q]}=${cp1251Url(name)}${from ? '&' + t[1] + '__ENTRY_DATE1D=' + from.split('-').reverse().join('.') : ''}`;
}
const mcText = h => stripTags(h).replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
// страница выдачи: { state, total, a, b, rows, bad, next, vn, srvs }. Столбцы — по заголовкам таблицы; строка без номера карточки — в bad
function myCasesPage(html, url) {
  const rows = [], text = mcText(html); let bad = 0, cols = null;
  for (const m of String(html || '').matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
    const tr = m[0], nsHead = !/name_op=case/i.test(tr) && /<td\b[^>]*lawcase-number-td/i.test(tr), th = [...tr.matchAll(nsHead ? /<td\b[^>]*>([\s\S]*?)<\/td>/gi : /<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map(x => mcText(x[1]).toLowerCase());
    if (th.length > 3 && /дела/.test(th[0])) { const at = re => th.findIndex(x => re.test(x)); cols = { date: at(/поступл/), info: at(/категори|сторон|правонаруш|^лиц|^информаци/), judge: at(/судья/), done: at(/дата\s*решен/), res: at(/^решение|результат/), force: at(/законн/) }; if (cols.judge === cols.info) cols.judge = th.findIndex(x => /^судья/.test(x)); continue; }
    if (!/name_op=case/i.test(tr)) continue;
    const td = [...tr.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(x => x[1]), a = tr.match(/<a\b[^>]*href\s*=\s*["']?([^"'\s>]*name_op=case[^"'\s>]*)[^>]*>([\s\S]*?)<\/a>/i);
    let u = ''; try { u = a ? nsCard(new URL(decodeEntities(a[1]), url).href, mcText(a[2])) : ''; } catch (e) { u = ''; }
    const id = (u.match(/[?&]case_id=(\d+)/) || [])[1]; if (!id || !cols || hostOf(u) !== hostOf(url)) { bad++; continue; }
    if (rows.some(x => x.id === id)) continue;
    const cell = k => (cols[k] >= 0 && td[cols[k]] !== undefined ? td[cols[k]] : ''), day = k => { const x = mcText(cell(k)).match(RE_DATE); return x ? egDate(x[1]) : ''; };
    // «2-3762/2026 ~ М-3137/2026» — номер дела и номер материала до принятия; «5-10/2025 (5-9/2024;)» — номер и прежние номера
    const no = mcText(td[0]), nos = no.match(/[0-9А-Яа-яA-Za-z]{1,6}-[0-9А-Яа-я-]{1,12}\/\d{2,4}/g) || [];
    // кассация: «8Г-38183/2026 [88-33544/2026]» — первый номер у жалобы, номер дела в скобках
    const br = no.match(/\[\s*([^\]\s]{3,30})\s*\]/); if (br && nos.includes(br[1])) nos.unshift(...nos.splice(nos.indexOf(br[1]), 1));
    const lines = cell('info').split(/<br\s*\/?>/i).map(mcText).filter(Boolean), lab = re => lines.filter(x => re.test(x)).map(x => x.slice(x.indexOf(':') + 1).trim()).join('; ').slice(0, 300);
    const labelled = lines.some(x => /^КАТЕГОРИЯ\s*:/i.test(x));
    rows.push({ id, no: (nos[0] || no).slice(0, 40), also: nos.slice(1, 5), date: day('date'), cat: (labelled ? lab(/^КАТЕГОРИЯ\s*:/i) : '').slice(0, 300), sides: (labelled ? lines.filter(x => !/^(КАТЕГОРИЯ|Суд|Номер дела)[^:]*:/i.test(x)) : lines).slice(0, 40).map(x => x.slice(0, 300)),
      court1: lab(/^Суд[^:]*первой инстанции\s*:/i), no1: lab(/^Номер дела в первой инстанции\s*:/i).slice(0, 60), judge: mcText(cell('judge')).slice(0, 80), done: day('done'), res: mcText(cell('res')).slice(0, 160), url: u });
  }
  const tot = text.match(/Всего по запросу найдено\D{0,12}(\d+)/i), ab = text.match(/записи с\s*(\d+)\s*по\s*(\d+)/i), nx = [...String(html || '').matchAll(/<a\b[^>]*>/gi)].map(x => decodeEntities(x[0])).find(x => /title\s*=\s*["']?Следующая страница/i.test(x));
  const none = /данных по запросу не (обнаружено|найдено)/i.test(text), p = nx && nx.match(/[?&]page=(\d+)/), vn = nx && nx.match(/[?&]vnkod=([0-9A-Za-z]{4,12})/);
  // v3.54: новый образец — по 20 записей, ссылки листания без подписи «Следующая страница»
  if (NS_RE.test(String(html || ''))) { const total = tot ? Number(tot[1]) : none ? 0 : -1, b = ab ? Number(ab[2]) : 0, nn = Math.floor(b / 20) + 1, l = b && b < total ? [...String(html).matchAll(/href\s*=\s*["']([^"']*?[?&;]_page=(\d+)[^"']*)/gi)].find(x => Number(x[2]) === nn) : null;
    return { rows, bad, total, a: ab ? Number(ab[1]) : 0, b, next: l ? nn : 0, vn: l ? (decodeEntities(l[1]).match(/[?&]vnkod=([0-9A-Za-z]{4,12})/) || [])[1] || '' : '', srvs: [], size: 20, ns: true, state: rows.length || bad ? 'found' : none ? 'none' : 'unknown' }; }
  return { rows, bad, total: tot ? Number(tot[1]) : none ? 0 : -1, a: ab ? Number(ab[1]) : 0, b: ab ? Number(ab[2]) : 0, next: p ? Number(p[1]) : 0, vn: vn ? vn[1] : '', srvs: [...new Set([...String(html || '').matchAll(/srv_num=(\d)\b/g)].map(x => x[1]))].filter(x => x !== '0'),
    state: rows.length || bad ? 'found' : CAP_BAD.test(html) ? 'captcha' : none ? 'none' : /captcha|провер(очн|яющ)\S* (код|числ)|код с картинки/i.test(html) || pageBlocked(html) ? 'captcha' : 'unknown' };
}
// Суды Москвы: один поиск портала — сразу по Мосгорсуду и всем районным. Портал ищет слово целиком и хранит инициалы: «Фамилия» и «Фамилия И.О.» находит,
// «Фамилия Имя Отчество» — нет (проверено 27.12.2026), поэтому полное имя сокращается. Представителя портал показывает не во всех делах (27.12.2026 — только в материалах исполнения)
const MOS_SITE = 'https://mos-gorsud.ru', MOS_ON_PAGE = 15;
const mosName = n => { const w = String(n).trim().split(' '); return w.length >= 3 && w.slice(1, 3).every(x => /^[А-ЯЁа-яё-]{2,}$/.test(x)) ? w[0] + ' ' + w[1][0].toUpperCase() + '.' + w[2][0].toUpperCase() + '.' : w.length === 2 && /^[А-ЯЁа-яё-]{2,}$/.test(w[1]) ? w[0] : n; };
const mosCasesUrl = (name, from, page) => MOS_SITE + '/search?formType=fullForm&participant=' + encodeURIComponent(mosName(name)) + (from ? '&caseDateFrom=' + from.split('-').reverse().join('.') : '') + (page > 1 ? '&page=' + page : '');
function mosCasesPage(html, url, page) {
  const h = visibleHtml(html), text = mcText(h), rows = [], tb = (h.match(/<table\b[^>]*search-form__table[\s\S]*?<\/table>/i) || [''])[0]; let bad = 0;
  const th = [...tb.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map(x => mcText(x[1]).toLowerCase()), at = re => th.findIndex(x => re.test(x)), cols = { sides: at(/^сторон/), state: at(/состояни/), cat: at(/категори/), judge: at(/^судья/) };
  for (const m of tb.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)) {
    if (!/\/details\//.test(m[0])) continue;
    const td = [...m[0].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(x => x[1]), a = (td[0] || '').match(/<a\b[^>]*href\s*=\s*"([^"]*\/details\/[^"]*)"[^>]*>([\s\S]*?)<\/a>/i); let u = null;
    try { u = a ? new URL(decodeEntities(a[1]), url) : null; } catch (e) { u = null; }
    const id = u && (u.pathname.match(/\/details\/([0-9a-f-]{20,40})$/i) || [])[1], no = a ? mcText(a[2]) : '';
    if (!id || !no || cols.sides < 0 || !hostIn(u.hostname, 'mos-gorsud.ru')) { bad++; continue; }
    if (rows.some(x => x.id === id)) continue;
    const cell = k => (cols[k] >= 0 && td[cols[k]] !== undefined ? td[cols[k]] : '');
    // «<p>Истец</p>имя<br/><p>Ответчик</p>имя» — роль и имя одной строкой
    const sides = cell('sides').split(/<br\s*\/?>/i).map(x => { const r = x.match(/<p\b[^>]*>([\s\S]*?)<\/p>([\s\S]*)$/i); return r ? mcText(r[1]) + ': ' + mcText(r[2]) : mcText(x); }).filter(x => x && !/:\s*$/.test(x));
    const nos = [...td[0].matchAll(/<nobr>([\s\S]*?)<\/nobr>/gi)].map(x => mcText(x[1])).filter(x => x && x !== no), p = u.pathname.split('/');
    rows.push({ id, no: no.slice(0, 40), also: [...new Set(nos)].slice(0, 4), date: '', cat: mcText(cell('cat')).slice(0, 300), sides: sides.slice(0, 40).map(x => x.slice(0, 300)), court1: '', no1: '', judge: mcText(cell('judge')).slice(0, 80), done: '', res: mcText(cell('state')).slice(0, 160),
      url: u.origin + u.pathname, court: mosCard({}, u.href).court || '', kind: (p[p.indexOf('cases') + 1] || '').slice(0, 40) });
  }
  const tot = text.match(/найдено записей:\s*(\d+)/i), none = !tb && /ничего не найдено/i.test(text), total = tot ? Number(tot[1]) : none ? 0 : -1, a = (page - 1) * MOS_ON_PAGE + 1, b = total > 0 ? Math.min(total, page * MOS_ON_PAGE) : 0;
  return { rows, bad, total, a, b, next: b && b < total ? page + 1 : 0, vn: '', srvs: [], size: MOS_ON_PAGE, state: rows.length || bad ? 'found' : CAP_BAD.test(html) ? 'captcha' : none ? 'none' : /smartcaptcha|не робот|код с картинки/i.test(text) || pageBlocked(html) ? 'captcha' : 'unknown' };
}
const mcName = v => { const n = String(v || '').replace(/\s+/g, ' ').trim().slice(0, 80); return n.replace(/[^А-Яа-яЁё]/g, '').length >= 3 && /^[А-Яа-яЁё][А-Яа-яЁё\-. ]+$/.test(n) ? n : ''; };
// Запрос: { name, from: ГГГГ-ММ-ДД или '', items: [{ site, q, name?, srv?, page?, vn? }] }; q = 'mos' — все суды Москвы; name у строки — вместо общего. Ответ по каждой картотеке: state — found | none (сайт сам ответил
// «не обнаружено») | captcha | unknown | error; full — прочитано всё, что сайт насчитал; next — откуда продолжить, если не хватило времени;
// gap — пропущенное на уже прочитанных страницах (после продолжения список всё равно не полный); srvs — другие серверы картотеки, их программа спрашивает отдельно. Один суд — один запрос в каждый момент
async function myCases(body, own) {
  const clean = (own && own.name) || mcName, name = clean(body.name), from = String(body.from || ''), raw = Array.isArray(body.items) ? body.items : [], nameOf = it => (it.name === undefined ? name : clean(it.name));
  if (raw.some(it => it && !nameOf(it)) || (!raw.length && !name)) return { ok: false, error: 'фамилия — русскими буквами, от 3 знаков' };
  if (from && !(/^\d{4}-\d{2}-\d{2}$/.test(from) && Date.parse(from) > 0)) return { ok: false, error: 'дата не распознана' };
  const all = raw.filter(x => x && (x.q === 'mos' ? hostOf(x.site) === 'mos-gorsud.ru' : pskFind(x.q) ? hostOf(x.site) === 'mirsud.pskov.ru' : Object.prototype.hasOwnProperty.call(MC_NAME, x.q) && hostKind(String(x.site || '')) === 'sudrf') && /^https:/.test(String(x.site)));
  if (!all.length) return { ok: false, error: 'нет сайтов судов: *.sudrf.ru или mos-gorsud.ru' };
  const items = all.slice(0, (own && own.max) || MC_MAX), till = Date.now() + ((own && own.ms) || Number(process.env.MC_BUDGET_MS) || MC_BUDGET_MS), left = () => till - Date.now(), out = new Array(items.length);
  const pause = Number(process.env.MC_PAUSE_MS) || 1200;
  const seenPages = new Map();
  const get = async url => { if (seenPages.has(url)) return seenPages.get(url); for (let i = 0; ; i++) {
    if (left() < 3000) throw Object.assign(new Error('не хватило времени'), { time: true });
    const p = await fetchPageSmart(url, Math.min(MC_PAGE_MS, left()));
    if (!courtBusy(p) && p.status !== 429) { if (p.status >= 400) throw new Error('сайт не отдал страницу (HTTP ' + p.status + ')'); if (NS_RE.test(p.text)) seenPages.set(url, p); return p; }
    if (i >= 2) throw new Error('сайт суда временно не отвечает (перегружен) — повторите позже'); await sleep(Math.min(2000 + i * 2000, Math.max(0, left())));
  } };
  const asked = new Set();
  const one = async (it, i) => {
    const name = nameOf(it), psk = pskFind(it.q), mos = psk || it.q === 'mos', cap = mos ? null : capOf(it.cap), urlOf = (srv, page, vn) => (psk ? pskCasesUrl(it.q, name, from, page) : mos ? mosCasesUrl(name, from, page) : nv ? nsUrl(it.site, nv, it.q, { name, from }, srv, page, vn) : myCasesUrl(it.site, it.q, name, from, srv, page, vn)); let nv = cap && cap.v ? cap.v : '';
    const srv = mcInt(it.srv, 9), first = mcInt(it.page, MC_PAGES); let vn = /^[0-9A-Za-z]{4,12}$/.test(String(it.vn || '')) ? String(it.vn) : '', page = first, seen = 0;
    const r = out[i] = { site: hostOf(it.site), q: it.q, name, srv, page: first, state: '', full: false, total: -1, rows: [], next: null, srvs: [], err: '', open: urlOf(srv, 1, '') }, askKey = r.site + '|' + srv + '|' + (cap ? cap.id + cap.code : '');
    if (asked.has(askKey)) { r.state = 'captcha'; r.err = 'сайт просит код с картинки'; return 0; }
    try {
      for (;;) {
        let url = capUrl(urlOf(srv, page, vn), cap), p = await get(url);
        // v3.54: сайт нового образца прежний запрос не понимает и отдаёт весь архив
        if (!mos && !nv && NS_RE.test(p.text)) { const f = await nsOf(it.site, srv, get); if (!f) throw new Error('форма поиска на сайте суда не распознана'); nv = f.v; r.open = urlOf(srv, 1, '') || r.open;
          if (!urlOf(srv, 1, '')) { r.state = 'none'; r.total = 0; r.full = true; break; } if (f.cap) { r.state = 'captcha'; break; } await sleep(pause); url = urlOf(srv, page, vn); p = await get(url); }
        if (!mos && SDP_NO.test(p.text)) { const l = srvsOf((await get(sdpMain(it.site))).text).filter(x => x !== String(srv)); if (srv === 1 && l.length) { r.state = 'none'; r.total = 0; r.full = true; r.srvs = l; } else { r.state = 'unknown'; r.err = 'страница не распознана'; } break; }
        const m = psk ? pskCasesPage(p.text, url, page) : mos ? mosCasesPage(p.text, p.url || url, page) : myCasesPage(p.text, p.url || url);
        if (m.state === 'captcha' && page !== first && !r.err) { r.next = { page, vn }; break; }
        // продолжение не распознано — прочитанное остаётся, но полным список не считается
        if (m.state !== 'found') { if (page === first) { r.state = m.state; r.total = m.total; r.full = m.state === 'none' && page === 1; if (page > 1) r.err = 'страница ' + page + ' не распознана'; } else r.err = 'страница ' + page + ' не распознана'; r.srvs = [...new Set(r.srvs.concat(m.srvs))].filter(x => x !== String(srv)); break; }
        r.state = 'found'; r.total = m.total; r.srvs = [...new Set(r.srvs.concat(m.srvs))].filter(x => x !== String(srv));
        const was = r.rows.length; for (const x of m.rows) if (!r.rows.some(y => y.id === x.id)) r.rows.push(x);
        seen += m.rows.length; if (m.bad) { r.err = 'строк не прочитано: ' + m.bad; }
        // сверка со счётом сайта: номера записей идут подряд, последняя — последняя из насчитанных
        if (m.total < 0 || !m.b || m.a !== (page - 1) * (m.size || 25) + 1 || m.b - m.a + 1 !== m.rows.length + m.bad) { r.err = r.err || 'счёт записей на странице не сошёлся'; if (!m.next) break; }
        if (!m.next || m.b >= m.total) { r.full = !r.err && m.b === m.total; if (!r.full && !r.err) r.err = 'сайт показал не все записи'; break; }
        if (m.next !== page + 1 || r.rows.length === was || page >= MC_PAGES) { r.err = r.err || 'страницы идут не подряд'; break; }
        page = m.next; vn = m.vn || vn; r.next = { page, vn }; await sleep(pause);
      }
      if (r.full || r.err) r.next = null;
    } catch (e) { const gap = r.err; if (gap) r.gap = gap; if (e && e.time) { r.next = { page, vn }; if (!r.state) r.state = 'error'; r.err = 'не хватило времени'; } else { if (!r.rows.length) r.state = 'error'; r.err = errText(e); r.next = r.rows.length ? { page, vn } : null; } }
    // v3.54: общая картотека гражданских дел и КАС — строки своей, и после обрыва тоже; счёт — по ним
    if (nv && nsShared(nv, it.q)) { r.rows = r.rows.filter(x => nsKas(x.no) === (it.q[0] === 'p')); if (r.full) { r.total = r.rows.length; if (!r.rows.length) r.state = 'none'; } }
    if (r.state === 'captcha') { r.err = 'сайт просит код с картинки'; asked.add(askKey); } else if (r.state === 'unknown') r.err = 'страница не распознана';
    return seen;
  };
  // очередь по судам: разные суды — одновременно, картотеки одного — по одной
  const hosts = new Map(); items.forEach((it, i) => { const h = hostOf(it.site).replace(/--/g, '.'); if (!hosts.has(h)) hosts.set(h, []); hosts.get(h).push([it, i]); });
  const queue = [...hosts.values()];
  await Promise.all(Array.from({ length: Math.min(MC_PARALLEL, queue.length) }, async () => { while (queue.length) { const l = queue.shift(); for (let k = 0; k < l.length; k++) { if (k) await sleep(pause); await one(l[k][0], l[k][1]); } } }));
  return { ok: true, name, from, results: out, rest: all.length - items.length, ver: COLLECTOR_VER };
}

// ── основной сценарий ────────────────────────────────────────────────
async function main() {
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); }
  catch (e) { console.error('Не найден или повреждён collector-config.json (' + CONFIG_PATH + ').\nСкопируйте collector-config-example.json в collector-config.json и заполните.'); process.exit(1); }
  for (const k of ['bridge', 'secret']) if (!cfg[k]) { console.error('В конфиге не заполнено поле "' + k + '".'); process.exit(1); }
  const linksPath = path.isAbsolute(cfg.linksFile || '') ? cfg.linksFile : path.join(DIR, cfg.linksFile || 'дела-для-коллектора.json');
  let pack;
  try { pack = JSON.parse(fs.readFileSync(linksPath, 'utf8')); }
  catch (e) { console.error('Не найден список дел: ' + linksPath + '\nСкачайте его в CRM: Ещё → Мониторинг → Коллектор судов.'); process.exit(1); }
  if (!pack || pack.format !== 'crm-advokat-links' || !Array.isArray(pack.cases)) { console.error('Файл списка дел не похож на выгрузку CRM (format=crm-advokat-links).'); process.exit(1); }

  log(`Старт (коллектор v${COLLECTOR_VER}, Node ${process.version}): дел ${pack.cases.length}, выгрузка от ${pack.exportedAt || '—'}${DRY ? ' (пробный прогон, без отправки)' : ''}`);
  const { events, stats } = await collectRun(pack, cfg, log, 0);
  log(`Собрано событий: ${events.length} (страниц: ${stats.pages}, движение: ${stats.flowRows}, блокировок: ${stats.blocked}, КАД пропущено: ${stats.kadSkipped}, не распознано: ${stats.unparsed}, ошибок: ${stats.failed})`);
  { // v3.4: изменения с прошлого прогона — по слепку рядом со скриптом
    const STATE_PATH = path.join(DIR, 'collector-state.json'); let prevState = null;
    try { prevState = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8')); } catch (e) {}
    const diff = diffEvents(prevState, events, todayISO());
    if (diffCount(diff)) { log(`Изменения с прошлого сбора (${diffCount(diff)}):`); changesText(diff).forEach(l => log('  ' + l)); }
    else if (prevState) log('Изменений с прошлого сбора нет.');
    if (!DRY && !stats.partial) { try { fs.writeFileSync(STATE_PATH, JSON.stringify(snapshotOf(events), null, 1)); } catch (e) {} }
  }
  if (DRY) {
    for (const e of events.slice(0, 20)) console.log('  •', e.date, e.eventType, '—', e.title, e.courtNo ? `[${e.courtNo}]` : '');
    if (events.length > 20) console.log(`  … и ещё ${events.length - 20}`);
    log('Пробный прогон завершён, на сервер ничего не отправлено.');
    return;
  }
  if (!events.length) { log('Отправлять нечего.'); return; }
  try {
    const res = await sendEvents(cfg, events);
    log(`Отправлено на сервер: ${res.sent}${(res.added || res.updated) ? ` (новых ${res.added}, обновлено ${res.updated})` : ''}. Теперь в CRM: Ещё → Мониторинг → «Получить сейчас».`);
  } catch (e) {
    log('✗ Отправка не удалась: ' + e.message);
    if (/unknown_action/.test(String(e.message))) {
      log('   Причина: на сервере старая версия функции — в ней нет действия eventsput.');
      log('   Решение: в консоли Яндекс Облака откройте функцию → «Редактор» → замените содержимое index.js файлом «Сервер_v170_index.js» → «Создать версию». Данные и настройки не пострадают.');
    }
    process.exit(1);
  }
}

// ── самопроверка парсера (без сети) ─────────────────────────────────
function runTests() {
  let pass = 0, fail = 0;
  const t = (name, cond) => { if (cond) pass++; else { fail++; console.log('FAIL:', name); } };

  const FIX = `
  <html><head><meta charset="windows-1251"></head><body>
  <table id="tablcont">
    <tr><th>Наименование события</th><th>Дата события</th><th>Время</th><th>Зал</th><th>Результат события</th><th>Дата размещения</th></tr>
    <tr><td>Судебное заседание</td><td>25.09.2026</td><td>10:30</td><td>5</td><td></td><td>01.08.2026</td></tr>
    <tr><td>Судебное заседание</td><td>10.08.2026</td><td>09:00</td><td>5</td><td>Заседание отложено</td><td>10.08.2026</td></tr>
    <tr><td>Предварительное судебное заседание (беседа)</td><td>01.06.2026</td><td>14:00</td><td>3</td><td>Назначено судебное заседание</td><td></td></tr>
    <tr><td>Решение</td><td>12.08.2026</td><td></td><td></td><td>Опубликовано</td><td>15.08.2026</td></tr>
    <tr><td>Судья</td><td>Иванова И.И.</td></tr>
  </table></body></html>`;

  const page = parseCasePage(FIX);
  t('судья распознан', page.judge === 'Иванова И.И.');
  t('заседаний найдено 3', page.hearings.length === 3);
  t('будущее заседание: время', page.hearings[0].time === '10:30');
  t('будущее заседание: зал', page.hearings[0].room === '5');
  t('прошедшее: результат', page.hearings[1].result === 'Заседание отложено');
  t('публикация акта найдена', page.acts.length === 1 && page.acts[0].date === '12.08.2026');

  const evs = buildEvents(page, { number: 'Д-5/2026', uid: '33RS0011-01-2026-000123-45', courtNo: '2-345/2026', stage: 'Первая инстанция', url: 'https://kovrovsky--wld.sudrf.ru/x', today: '2026-08-18', sinceDays: 45 });
  t('событий 3 (будущее + результат + акт; старая беседа отсечена)', evs.length === 3);
  const hFut = evs.find(e => e.date === '2026-09-25');
  t('hearing: тип и дата', !!hFut && hFut.eventType === 'hearing');
  t('hearing: заголовок с временем и залом', !!hFut && /25\.09\.2026 в 10:30, зал 5/.test(hFut.title));
  t('externalId стабилен', !!hFut && hFut.externalId === 'sud|2-345/2026|2026-09-25|10:30|h');
  const hRes = evs.find(e => e.date === '2026-08-10');
  t('результат прошедшего — notice? нет, hearing-обновление', !!hRes && /Заседание отложено/.test(hRes.title));
  const act = evs.find(e => /акт/i.test(e.title));
  t('акт: notice с датой', !!act && act.eventType === 'notice' && act.date === '2026-08-12');
  t('caseUid прокинут', evs.every(e => e.caseUid === '33RS0011-01-2026-000123-45'));

  // v3.13: API Assist → структуры разбора
  const AAJ = { success: 1, case_title: 'ДЕЛО № 2-632/2026 ~ М-608/2026', court_title: 'Ковровский городской суд Владимирской области',
    attributes: [{ name: 'Уникальный идентификатор дела', value: '33RS0011-01-2026-000123-45' }, { name: 'Дата поступления', value: '05.06.2026' }, { name: 'Судья', value: 'Иванова И.И.' }],
    events: [ [{ name: 'Наименование события', value: 'Регистрация иска (заявления, жалобы) в суде и принятие его к производству' }, { name: 'Дата', value: '05.06.2026' }, { name: 'Время', value: '16:07' }, { name: 'Зал судебного заседания', value: '' }, { name: 'Результат события', value: '' }, { name: 'Основание для выбранного результата события', value: '' }],
      [{ name: 'Наименование события', value: 'Судебное заседание' }, { name: 'Дата', value: '25.09.2026' }, { name: 'Время', value: '10:30' }, { name: 'Зал судебного заседания', value: 'Зал №5' }, { name: 'Результат события', value: '' }, { name: 'Основание для выбранного результата события', value: '' }],
      [{ name: 'Наименование события', value: 'Предварительное судебное заседание' }, { name: 'Дата', value: '10.08.2026' }, { name: 'Время', value: '09:00' }, { name: 'Зал судебного заседания', value: '5' }, { name: 'Результат события', value: 'Назначено судебное заседание' }, { name: 'Основание для выбранного результата события', value: '' }] ],
    sides: [ [{ name: 'Вид лица, участвующего в деле', value: 'ИСТЕЦ' }, { name: 'Фамилия / наименование', value: 'Шашина Марина Михайловна' }, { name: 'ИНН', value: '' }], [{ name: 'Вид лица, участвующего в деле', value: 'ОТВЕТЧИК' }, { name: 'Фамилия / наименование', value: 'ООО "Экоквартал"' }, { name: 'ИНН', value: '7700000000' }] ] };
  const aa = aaToPage(AAJ);
  t('API Assist: заседаний 2, регистрация — не заседание', aa.page.hearings.length === 2 && aa.flow.length === 3);
  t('API Assist: будущее заседание — время и зал без «Зал №»', aa.page.hearings[0].time === '10:30' && aa.page.hearings[0].room === '5');
  t('API Assist: результат прошедшего', aa.page.hearings[1].result === 'Назначено судебное заседание');
  t('API Assist: карточка — УИД, номер, судья, суд, дата поступления, стороны', aa.card.uid === '33RS0011-01-2026-000123-45' && aa.card.number === '2-632/2026' && aa.card.judge === 'Иванова И.И.' && /Ковровский/.test(aa.card.court) && aa.card.registered === '2026-06-05' && aa.card.parties.length === 2 && aa.card.parties[1].inn === '7700000000');
  const aaEv = buildEvents(aa.page, { number: 'Д-5/2026', uid: aa.card.uid, courtNo: aa.card.number, stage: 'Первая инстанция', url: 'https://kovrovsky--wld.sudrf.ru/x', today: '2026-08-18', sinceDays: 45 });
  t('API Assist: события строятся теми же функциями', aaEv.some(e => e.eventType === 'hearing' && e.date === '2026-09-25' && /зал 5/.test(e.title)));
  t('API Assist выключен без ключа', !aaEnabled());

  // распознавание хостов
  t('sudrf', hostKind('https://kovrovsky--wld.sudrf.ru/modules.php?name=sud_delo') === 'sudrf');
  t('mos', hostKind('https://mos-gorsud.ru/rs/babushkinskij/services/cases/civil/details/abc') === 'mos');
  t('v3.46: похожее имя — не сайт суда', ['https://xmos-gorsud.ru/', 'https://my-mos-sud.ru/', 'https://xarbitr.ru/', 'https://xsudrf.ru/', 'https://mos-gorsud.ru.example.org/'].every(u => hostKind(u) === 'other') && hostKind('https://www.mos-gorsud.ru./mgs') === 'mos' && hostKind('https://vladimir.arbitr.ru/') === 'kad');
  t('v3.46: суд Москвы — по адресу', mosCard({ court: '02' }, 'https://mos-gorsud.ru/rs/tverskoj/services/x').court === 'Тверской районный суд г. Москвы' && mosCard({}, 'https://mos-gorsud.ru/mgs/services/x').court === 'Московский городской суд' && !('court' in mosCard({ court: '33а' }, 'https://mos-gorsud.ru/search')) && mosCard({ court: 'Суд' }, 'https://raj--vym.sudrf.ru/').court === 'Суд');
  // v3.31: карточка портала судов Москвы (разметка настоящей страницы 04.11.2026, данные вымышленные)
  const MOS = `<html><head><script>window.useRecaptcha = true; window.reCaptchaApiKey = 'ysc1_x';</script></head><body>
    <div class="row"><div class="left">Уникальный идентификатор дела</div><div class="right">77RS0001-02-2026-000001-11</div></div>
    <div class="row"><div class="left">Номер дела ~ материала</div><div class="right">02-0001/2026 &#8764; М-0002/2026</div></div>
    <div class="row"><div class="left">Дата поступления</div><div class="right">30.09.2026</div></div>
    <div class="row"><div class="left">Стороны</div><div class="right"><p class="table-bold-text">Истец</p>Вымыслов В.В.<br/><p class="table-bold-text">Ответчик</p>ООО "Пример"<br/></div></div>
    <div class="row"><div class="left">\u0043удья</div><div class="right">Примерова П.П.</div></div>
    <div>Движение дела</div><div>История состояний</div>
    <table><tr><th>Дата</th><th>Состояние</th><th>Документ-основание</th></tr>
      <tr><td>30.09.2026</td><td>Регистрация поступившего заявления</td><td></td></tr>
      <tr><td>07.10.2026</td><td>Заявление принято к производству</td><td></td></tr>
      <tr><td>07.10.2026</td><td>Подготовка к рассмотрению</td><td>Определение о подготовке дела к судебному разбирательству</td></tr></table>
    <div>Судебные заседания и беседы</div>
    <table><tr><th>Дата и время</th><th>Зал</th><th>Стадия</th><th>Результат</th><th>Основание назначения судебного заседания</th><th>Тип судебного заседания/слушания</th></tr>
      <tr><td>17.10.2026 14:20</td><td>304</td><td>Беседа</td><td>Рассмотрение завершено</td><td></td><td></td></tr>
      <tr><td>17.11.2026 10:00</td><td>304</td><td>Судебное заседание</td><td></td><td></td><td>Открытое</td></tr></table>
    <table><tr><th>Дата документа</th><th>Вид документа</th><th>Текст документа</th></tr><tr><td>07.10.2026</td><td>Определение о принятии заявления к производству</td><td></td></tr></table>
  </body></html>`;
  t('v3.31 Москва: настройка useRecaptcha в коде — не блокировка; видимая капча — блокировка', !pageBlocked(MOS) && pageBlocked('<html><body><div class="smart-captcha">Подтвердите, что вы не робот (captcha)</div></body></html>') && pageBlocked('<html><body>Доступ ограничен</body></html>'));
  const mp = parseCasePage(MOS), mf = parseFlow(MOS), mc = parseCaseCard(MOS);
  t('v3.31 Москва: заседания — дата и время в одной ячейке, вид из «Стадии», зал, результат', mp.hearings.length === 2 && mp.hearings[0].date === '17.10.2026' && mp.hearings[0].time === '14:20' && mp.hearings[0].label === 'Беседа' && mp.hearings[0].room === '304' && mp.hearings[0].result === 'Рассмотрение завершено' && mp.hearings[1].label === 'Судебное заседание (Открытое)' && mp.hearings[1].time === '10:00');
  t('v3.31 Москва: история состояний — название из «Состояния», строки одного дня не сливаются', mf.length === 3 && mf[0].title === 'Регистрация поступившего заявления' && mf[2].title === 'Подготовка к рассмотрению' && mf[2].basis === 'Определение о подготовке дела к судебному разбирательству');
  t('v3.31 Москва: судья с латинской «C» в подписи, стороны, номер, без подписи столбца в «Результате»', mc.judge === 'Примерова П.П.' && mc.number === '02-0001/2026' && mc.parties.length === 2 && mc.parties[0].role === 'Истец' && mc.parties[0].name === 'Вымыслов В.В.' && mc.parties[1].name === 'ООО "Пример"' && !mc.result);
  const mc2 = parseCaseCard('<div class="row"><div class="left">Номер заявления</div><div class="right">Ма-0003/2026</div></div><div class="row"><div class="left">Подсудимый</div><div class="right">Вымыслов В.В.<br>(Ст. 158, Ч. 1)</div></div>');
  t('v3.31 Москва: номер заявления «Ма-…», подсудимый без статьи', mc2.number === 'Ма-0003/2026' && mc2.parties.length === 1 && mc2.parties[0].role === 'Подсудимый' && mc2.parties[0].name === 'Вымыслов В.В.');
  t('kad', hostKind('https://kad.arbitr.ru/card/xxxx') === 'kad');
  t('v3.65: портал мировых судей Псковской области', hostKind('https://mirsud.pskov.ru/courtsst/activity/decisioncs/?id=1') === 'pskov' && hostKind('https://xmirsud.pskov.ru/') === 'other');
  t('v3.65: порталы Чечни, Ставрополья, ХМАО и ЯНАО', hostKind('https://mirsud.yanao.ru/10/cases') === 'msport' && hostKind('https://old.mirsud.yanao.ru/') === 'other' && hostKind('https://arsk1.mirsud.tatarstan.ru/cases') === 'msport' && hostKind('https://n-savin3.mirsud.tatarstan.ru/') === 'msport' && hostKind('https://mirsud.tatarstan.ru/') === 'other' && hostKind('https://arsk1.mirsud.tatarstan.ru.example.com/') === 'other' && hostKind('https://mirsud86.ru/60/cases') === 'msport' && hostKind('https://mirsud86.ru.example.org/') === 'other' && pageHasNumber('№ 02-0020/2605/2027', '2-20/2605/2027') && hostKind('https://visaitovsky-5.mirsud-chr.ru/cases') === 'msport' && hostKind('https://stavmirsud.ru/1') === 'msport' && ['https://mirsud-chr.ru.example.org/', 'https://xstavmirsud.ru/', 'https://a.b.mirsud-chr.ru/'].every(u => hostKind(u) === 'other'));
  t('v3.65: номер участка с нулями и без', pageHasNumber('Дело № 02-0011/99/2026', '2-11/99/2026') && pageHasNumber('№ 2-11/99/2026', '02-0011/99/2026') && !pageHasNumber('№ 02-0111/99/2026', '2-11/99/2026') && !pageHasNumber('№ 02-0011/9/2026', '2-11/99/2026') && !pageHasNumber('2-011/2026', '2-11/2026'));
  t('v3.65: дата через дефис и невозможная дата', pskDay('07-10-2026') === '07.10.2026' && pskDay('31.02.2026') === '' && pskDay('01.01.0226') === '');

  // декодер cp1251: «Дело» = 0xC4 0xE5 0xEB 0xEE
  t('cp1251 вручную', decode1251(Buffer.from([0xC4, 0xE5, 0xEB, 0xEE])) === 'Дело');

  // даты
  t('isoOf', isoOf('5.9.2026') === '2026-09-05');
  t('isoOf мусор', isoOf('скоро') === '');

  // ── v3: УИД, «Движение дела», события caseflow ──
  const FIX_FLOW = `
  <html><body>
  Уникальный идентификатор дела 77RS0031-01-2026-004567-89
  <div>ДВИЖЕНИЕ ДЕЛА</div>
  <table>
    <tr><th>Наименование события</th><th>Дата события</th><th>Время</th><th>Зал</th><th>Результат события</th><th>Основание для выбранного результата события</th><th>Дата размещения</th></tr>
    <tr><td>Регистрация иска (заявления, жалобы) в суде</td><td>05.05.2026</td><td>09:10</td><td></td><td></td><td></td><td>05.05.2026</td></tr>
    <tr><td>Судебное заседание</td><td>19.08.2026</td><td>16:00</td><td>406</td><td>Вынесено решение</td><td>Иск удовлетворён частично</td><td>19.08.2026</td></tr>
    <tr><td></td><td>01.01.2026</td><td></td><td></td><td></td><td></td><td></td></tr>
  </table></body></html>`;
  t('parseUid: УИД найден', parseUid(FIX_FLOW) === '77RS0031-01-2026-004567-89');
  t('parseUid: нет УИД — пусто', parseUid('<html>нет</html>') === '');
  const flow = parseFlow(FIX_FLOW);
  t('движение: 2 строки, пустое название отсечено', flow.length === 2);
  t('движение: дата события, а не размещения', flow[0].date === '05.05.2026' && flow[0].time === '09:10');
  t('движение: результат и основание', flow[1].result === 'Вынесено решение' && flow[1].basis === 'Иск удовлетворён частично');
  t('движение: нет секции — пусто', parseFlow('<html>ничего</html>').length === 0);
  const fctx = { number: '2-345/2026', uid: parseUid(FIX_FLOW), courtNo: '2-345/2026', url: 'https://x' };
  const fev = buildFlowEvents(flow, fctx);
  t('caseflow: тип, УИД, source', fev.length === 2 && fev.every(e => e.eventType === 'caseflow' && e.caseUid === '77RS0031-01-2026-004567-89' && e.source === 'Коллектор судов'));
  t('caseflow: raw с результатом и основанием', /Вынесено решение/.test(fev[1].raw) && /Иск удовлетворён частично/.test(fev[1].raw));
  t('caseflow: у строки без результата raw без него', !/result/.test(fev[0].raw) && /09:10/.test(fev[0].raw));
  const idA = fev[1].externalId;
  t('caseflow: hash не зависит от результата (merge обновит запись)',
    buildFlowEvents([{ ...flow[1], result: '', basis: '' }], fctx)[0].externalId === idA);
  t('caseflow: другая дата — другой id',
    buildFlowEvents([{ ...flow[1], date: '20.08.2026' }], fctx)[0].externalId !== idA);
  t('caseflow: без УИД ключ по номеру',
    buildFlowEvents([flow[0]], { courtNo: '2-9/2026' })[0].externalId.startsWith('flow:2-9/2026:'));
  const fevJ = buildFlowEvents([flow[1]], { ...fctx, stage: 'Апелляция', judge: 'Иванова И.И.' })[0];
  t('caseflow: судья отдельным полем', fevJ.judge === 'Иванова И.И.');
  t('caseflow: инстанция в raw', /Апелляция/.test(fevJ.raw));
  const hevJ = buildEvents(page, { number: 'Д-5/2026', uid: '', courtNo: '2-345/2026', stage: '1', url: 'https://x', today: '2026-08-18', sinceDays: 45, judge: 'Иванова И.И.' });
  t('hearing: судья отдельным полем', hevJ.length > 0 && hevJ.every(e => e.judge === 'Иванова И.И.'));

  // ── v3: маршрутизация облачной функции и санитизация ──
  const dT = decodeFnEvent({ messages: [{ event_metadata: {} }] });
  t('таймер распознан', dT.kind === 'timer' && dT.action === 'collect');
  const dH = decodeFnEvent({ httpMethod: 'POST', isBase64Encoded: true,
    body: Buffer.from(JSON.stringify({ action: 'status', secret: 's1' }), 'utf8').toString('base64') });
  t('http+base64 распознан', dH.kind === 'http' && dH.action === 'status' && dH.secret === 's1');
  const dQ = decodeFnEvent({ httpMethod: 'GET', queryStringParameters: { action: 'status', secret: 'q' } });
  // v3.19: действие из адреса принимается, код из адреса — нет
  t('query: действие распознано, код из адреса не принят', dQ.action === 'status' && dQ.secret === '' && dQ.secretInUrl === true);
  const clean = sanitizeLinksPack({ format: 'crm-advokat-links', version: 1, cases: [
    { number: '2-1/2026', uid: 'U1', client: 'Смирнова Анна Петровна', clientPhone: '+7 900 000-00-00',
      links: [{ url: 'https://a.sudrf.ru/x', stage: 'Первая инстанция', courtNo: '2-1/2026', note: 'лишнее' }] },
    { number: 'без ссылок', links: [] } ] });
  t('санитизация: ФИО и лишние поля вычищены', !JSON.stringify(clean).includes('Смирнова') && !JSON.stringify(clean).includes('лишнее'));
  t('санитизация: дела без ссылок отброшены', clean.cases.length === 1 && clean.cases[0].links[0].url === 'https://a.sudrf.ru/x');
  t('санитизация: чужой формат отвергнут', sanitizeLinksPack({ format: 'x' }) === null);

  // ── v3.3: дайджест ──
  const EV = [
    { eventType:'hearing', date:'2026-09-09', title:'Заседание 09.09.2026 10:00', courtNo:'2-1/2026', judge:'Иванова И.И.', raw: JSON.stringify({ time:'10:00', room:'5' }) },
    { eventType:'hearing', date:'2026-09-20', title:'Заседание 20.09.2026', courtNo:'2-2/2026', raw:'{}' },
    { eventType:'caseflow', date:'2026-09-07', title:'Судебное заседание', courtNo:'2-1/2026', raw: JSON.stringify({ result:'Вынесено решение' }) },
    { eventType:'caseflow', date:'2026-08-01', title:'Регистрация иска', courtNo:'2-1/2026', raw:'{}' } ];
  const ST = { added:2, updated:1, failedCount:1, failed:[{ number:'2-3/2026', stage:'Апелляция', err:'HTTP 503' }] };
  const dg = buildDigest(EV, ST, '2026-09-08T04:31:00.000Z', 'changes');
  t('дайджест: шапка с датой и счётчиками', dg.startsWith('⚖ Сбор судов · 08.09.2026') && dg.includes('новых 2') && dg.includes('обновлено 1'));
  t('дайджест: заседание на завтра с временем, залом и судьёй', dg.includes('• 09.09 № 2-1/2026 10:00 зал 5 · Иванова И.И.'));
  t('дайджест: далёкое заседание не попало', !dg.includes('2-2/2026'));
  t('дайджест: движение за 3 дня с результатом', dg.includes('• 07.09 № 2-1/2026 — Судебное заседание → Вынесено решение') && !dg.includes('Регистрация иска'));
  t('дайджест: ошибки перечислены', dg.includes('Ошибок: 1') && dg.includes('2-3/2026 (Апелляция): HTTP 503'));
  t('дайджест: без изменений и заседаний — пусто в режиме changes', buildDigest([], { added:0, updated:0 }, '2026-09-08T04:31:00.000Z', 'changes') === '');
  t('дайджест: режим always шлёт и пустую сводку', buildDigest([], { added:0, updated:0 }, '2026-09-08T04:31:00.000Z', 'always').includes('Событий 0'));
  const big = Array.from({ length: 300 }, (_, i) => ({ eventType:'caseflow', date:'2026-09-08', title:'Событие номер ' + i + ' с длинным названием для проверки ограничения длины сообщения', courtNo:'2-' + i + '/2026', raw:'{}' }));
  t('дайджест: длина в пределах Telegram', buildDigest(big, { added:1 }, '2026-09-08T04:31:00.000Z', 'changes').length <= 3900);
  // ── v3.4: акты, слепок и изменения, группировка по хостам ──
  t('акт: решение первой инстанции', flowActKind('Судебное заседание', 'Вынесено решение по делу', 'Первая инстанция') === 'decision');
  t('акт: мотивированное решение', flowActKind('Изготовлено мотивированное решение в окончательной форме', '', 'Первая инстанция') === 'fullDecision');
  t('акт: апелляция', flowActKind('Судебное заседание', 'Вынесено апелляционное определение', 'Апелляция') === 'appeal' && flowActKind('Судебное заседание', 'Вынесено решение', 'Апелляция') === '');
  t('акт: кассация и вступление в силу', flowActKind('Судебное заседание', 'Оставлено без изменения', 'Кассация') === 'cass' && flowActKind('Решение вступило в законную силу', '', '') === 'inForce');
  t('акт: обычная строка — пусто', flowActKind('Регистрация иска', '', 'Первая инстанция') === '');
  const fevA = buildFlowEvents([{ title: 'Судебное заседание', date: '19.08.2026', result: 'Вынесено решение' }], { courtNo: '2-1/2026', stage: 'Первая инстанция' })[0];
  t('caseflow: raw.act проставлен', safeJson(fevA.raw).act === 'decision');
  const E1 = [
    { externalId: 'sud|2-1|2026-09-20|10:00|h', eventType: 'hearing', date: '2026-09-20', title: 'Заседание 20.09', courtNo: '2-1', raw: '{}' },
    { externalId: 'flow:2-1:aaaa', eventType: 'caseflow', date: '2026-09-01', title: 'Судебное заседание', courtNo: '2-1', raw: JSON.stringify({}) },
    { externalId: 'sud|2-2|2026-09-25|-|act', eventType: 'notice', date: '2026-09-25', title: 'Опубликован акт', courtNo: '2-2', raw: '' } ];
  const snap = snapshotOf(E1, '2026-09-10T00:00:00Z');
  t('слепок: все события, поля', Object.keys(snap.items).length === 3 && snap.items['sud|2-1|2026-09-20|10:00|h'].d === '2026-09-20');
  const E2 = [
    { externalId: 'sud|2-1|2026-10-02|10:00|h', eventType: 'hearing', date: '2026-10-02', title: 'Заседание 02.10', courtNo: '2-1', raw: '{}' },
    { externalId: 'flow:2-1:aaaa', eventType: 'caseflow', date: '2026-09-01', title: 'Судебное заседание', courtNo: '2-1', raw: JSON.stringify({ result: 'Заседание отложено' }) },
    { externalId: 'sud|2-2|2026-09-25|-|act', eventType: 'notice', date: '2026-09-25', title: 'Опубликован акт', courtNo: '2-2', raw: '' },
    { externalId: 'sud|2-3|2026-09-30|-|act', eventType: 'notice', date: '2026-09-30', title: 'Опубликован акт', courtNo: '2-3', raw: '' },
    { externalId: 'sud|2-4|2026-09-28|11:00|h', eventType: 'hearing', date: '2026-09-28', title: 'Заседание 28.09', courtNo: '2-4', raw: '{}' } ];
  const dd = diffEvents(snap, E2, '2026-09-12');
  t('изменения: перенос заседания', dd.moved.length === 1 && dd.moved[0].from === '2026-09-20' && dd.moved[0].to === '2026-10-02');
  t('изменения: новый результат', dd.results.length === 1 && dd.results[0].r === 'Заседание отложено');
  t('изменения: новый акт и новое заседание', dd.acts.length === 1 && dd.acts[0].c === '2-3' && dd.newHearings.length === 1 && dd.newHearings[0].c === '2-4');
  t('изменения: без слепка — пусто', diffCount(diffEvents(null, E2, '2026-09-12')) === 0 && diffCount(diffEvents({ items: {} }, E2, '2026-09-12')) === 0);
  t('изменения: текст', changesText(dd).join('\n').includes('• перенесено: № 2-1 20.09 → 02.10') && changesText(dd).join('\n').includes('• результат: № 2-1 01.09 Судебное заседание → Заседание отложено'));
  const dg34 = buildDigest([], { added: 0, updated: 0 }, '2026-09-12T04:31:00.000Z', 'changes', dd);
  t('дайджест: раздел изменений появляется даже без новых событий', dg34.includes('Изменения с прошлого сбора (4)') && dg34.includes('перенесено'));
  t('хост из ссылки', hostOf('https://kovrovsky--wld.sudrf.ru/modules.php?name=sud_delo') === 'kovrovsky--wld.sudrf.ru' && hostOf('мусор') === '');
  // ── v3.5: СУДиДЕЛО ──
  const recs = [{ id: 45, name: 'Д-7/2026', attributes: [{ code: 'x1', stringValue: 'А11-1234/2026' }, { code: 'x2', stringValue: 'https://kad.arbitr.ru/card/abc' }] }, { id: 46, name: 'Другое', attributes: [] }];
  t('СУДиДЕЛО: дело по номеру суда', sdFindCase(recs, 'А11-1234/2026', '') && sdFindCase(recs, 'А11-1234/2026', '').id === 45);
  t('СУДиДЕЛО: дело по ссылке, пробелы и регистр', sdFindCase(recs, '', 'https://KAD.arbitr.ru/card/abc').id === 45 && sdFindCase(recs, 'А11-9/2026', '') === null);
  const sch = sdScheduleToHearings({ items: [{ start: '2026-10-05T11:30:00', title: 'Судебное заседание, зал 3', stageName: 'Первая инстанция', comment: '' }, { start: '2026-10-20', title: 'Предварительное' }, { start: 'мусор' }] });
  t('СУДиДЕЛО: график → заседания', sch.length === 2 && sch[0].date === '05.10.2026' && sch[0].time === '11:30' && sch[0].room === '3' && sch[0].label.startsWith('Первая инстанция: ') && sch[1].time === '');
  const fl = sdProgressToFlow({ htmlTable: '<table><tr><th>Наименование события</th><th>Дата события</th><th>Результат события</th></tr><tr><td>Судебное заседание</td><td>19.08.2026</td><td>Вынесено решение</td></tr></table>' });
  t('СУДиДЕЛО: движение из HTML без заголовка', fl.length === 1 && fl[0].result === 'Вынесено решение');
  t('СУДиДЕЛО: конфиг без ключа — null, с ключом — url по умолчанию', sdCfg({}) === null && sdCfg({ sudodeloApiKey: 'k' }).url === 'https://api-sudodelo.torkndgov.ru' && sdCfg({ sudodeloApiKey: 'k', sudodeloAutocreate: '0' }).autocreate === false);
  // ── v3.6 ──
  t('crmNumber в событиях', buildEvents({ hearings: [{ date: '25.09.2026', time: '10:00', room: '', label: 'x', result: '' }], acts: [] }, { number: 'Д-19/2026', courtNo: '2-1', stage: 'Первая инстанция', sinceDays: 45, today: '2026-08-18' })[0].crmNumber === 'Д-19/2026'
    && buildFlowEvents([{ title: 'Регистрация', date: '01.09.2026' }], { number: 'Д-19/2026', courtNo: '2-1', stage: 'Первая инстанция' })[0].crmNumber === 'Д-19/2026');
  t('сверка страницы: номер есть', pageHasNumber('<td>Номер дела</td><td>2-1500/2026 ~ М-700/2026</td>', '2-1500/2026') && pageHasNumber('<b>№&nbsp;2 - 1500 / 2026</b>', '2-1500/2026'));
  t('сверка страницы: номера нет / без номера — не проверяем', !pageHasNumber('<td>Номер дела</td><td>2-1600/2026</td>', '2-1500/2026') && pageHasNumber('что угодно', ''));
  // ── v3.7: карточка дела ──
  const CARD = `<html><head><title>Ковровский городской суд Владимирской области - Судебное делопроизводство</title></head><body>
<table><tr><td>Уникальный идентификатор дела</td><td>33RS0011-01-2026-001500-11</td></tr><tr><td>Дата поступления</td><td>03.06.2026</td></tr>
<tr><td>Судья</td><td>Чепик Ирина Рашидовна</td></tr><tr><td>Категория дела</td><td>Споры, связанные с жилищными отношениями → О взыскании платы за жилую площадь</td></tr>
<tr><td>Номер дела</td><td>2-1500/2026 ~ М-700/2026</td></tr><tr><td>Результат рассмотрения</td><td>Иск удовлетворен</td></tr></table>
<table><tr><th>Вид лица</th><th>Лицо</th><th>Перечень статей</th></tr><tr><td>ИСТЕЦ</td><td>Горелова Мария Константиновна</td><td></td></tr><tr><td>ОТВЕТЧИК</td><td>ООО "Управляющая компания"</td><td></td></tr></table></body></html>`;
  const cd = parseCaseCard(CARD);
  t('карточка: номер (первый из пары), УИД, судья, дата, категория, результат, суд из title', cd.number === '2-1500/2026' && cd.uid === '33RS0011-01-2026-001500-11' && cd.judge === 'Чепик Ирина Рашидовна' && cd.registered === '2026-06-03' && /жилищными/.test(cd.category) && cd.result === 'Иск удовлетворен' && cd.court === 'Ковровский городской суд Владимирской области');
  t('карточка: стороны', cd.parties.length === 2 && cd.parties[0].role === 'Истец' && cd.parties[0].name === 'Горелова Мария Константиновна' && cd.parties[1].role === 'Ответчик' && cd.parties[1].name === 'ООО "Управляющая компания"');
  const cdM = parseCaseCard('<div>Номер дела</div><div>02-2485/2026</div><div>Судья</div><div>Обломова А.Н.</div><div>Истец: Кашицын Василий Евгеньевич</div><div>Ответчик: АО "Страховая"</div>');
  t('карточка Москвы: подписи в div, стороны через двоеточие', cdM.number === '02-2485/2026' && cdM.judge === 'Обломова А.Н.' && cdM.parties.length === 2 && cdM.parties[1].name === 'АО "Страховая"');
  const ce = buildCardEvent(cd, { number: 'Д-19/2026', courtNo: '2-1500/2026', stage: 'Первая инстанция', url: 'https://x' });
  t('событие casecard', ce.eventType === 'casecard' && ce.crmNumber === 'Д-19/2026' && JSON.parse(ce.raw).card.judge === 'Чепик Ирина Рашидовна' && ce.date === '2026-06-03');
  t('пустая страница — без события', buildCardEvent(parseCaseCard('<html></html>'), { number: 'x' }) === null);
  // ── v3.8 ──
  const P38 = '<table><tr><td>Решение вопроса о принятии иска (заявления, жалобы) к рассмотрению</td><td>03.09.2026</td><td>11:17</td><td></td><td>Иск (заявление, жалоба) принят к производству</td></tr><tr><td>Судебное заседание</td><td>30.09.2026</td><td>11:00</td><td>5</td><td></td></tr><tr><td>Подготовка дела (собеседование)</td><td>15.09.2026</td><td>10:00</td><td></td><td>Назначено судебное заседание</td></tr></table>';
  const pg38 = parseCasePage(P38);
  t('принятие иска к производству — не заседание; собеседование — заседание (явка в суд)', pg38.hearings.length === 2 && pg38.hearings[0].date === '30.09.2026' && pg38.hearings[0].room === '5' && pg38.hearings[1].date === '15.09.2026');
  t('все три строки остаются в движении дела', parseFlow('<div>ДВИЖЕНИЕ ДЕЛА</div>' + P38).length === 3);
  const P310 = '<table><tr><td>Вынесено определение о подготовке дела к судебному разбирательству</td><td>19.03.2026</td><td>10:00</td><td></td><td></td></tr><tr><td>Вынесено определение о назначении дела к судебному разбирательству</td><td>20.03.2026</td><td>10:00</td><td></td><td></td></tr><tr><td>Подготовка дела (собеседование)</td><td>25.03.2026</td><td>09:30</td><td>7</td><td></td></tr><tr><td>Судебное заседание</td><td>03.04.2026</td><td>14:00</td><td>7</td><td>Заседание отложено</td></tr></table>';
  t('v3.10: определения о подготовке/назначении — не заседания; собеседование и заседание — заседания', parseCasePage(P310).hearings.map(h => h.date).join() === '25.03.2026,03.04.2026');
  const P311 = '<table><tr><td>Судебное заседание</td><td>29.01.2026</td><td>15:00</td><td>Судебный зал №7</td><td></td></tr><tr><td>Судебное заседание</td><td>19.02.2026</td><td>15:30</td><td>кабинет судьи</td><td></td></tr><tr><td>Судебное заседание</td><td>24.06.2026</td><td>10:00</td><td>кабинет судьи</td><td>Вынесено решение</td></tr></table>';
  const h311 = parseCasePage(P311).hearings;
  t('v3.11: «Судебный зал №7» и «кабинет судьи» — место, а не итог', h311[0].room === 'зал 7' && h311[0].result === '' && h311[1].room === 'кабинет судьи' && h311[1].result === '' && h311[2].result === 'Вынесено решение');
  t('v3.11: суд страницы в событиях', buildEvents({ hearings: [{ date: '25.09.2026', time: '10:00', room: '', label: 'x', result: '' }], acts: [] }, { number: 'Д-1', courtNo: '2-1', stage: 'Апелляция', sinceDays: 45, today: '2026-08-18', court: 'Владимирский областной суд' })[0].court === 'Владимирский областной суд');
  t('сущности HTML в карточке', decodeEntities('Споры &rarr; жильё &laquo;а&raquo; &#8594; &#x2192; &amp;') === 'Споры → жильё «а» → → &');
  t('v3.9: вся история заседаний при allPast', buildEvents({ hearings: [{ date: '10.01.2024', time: '10:00', room: '', label: 'Судебное заседание', result: '' }, { date: '05.03.2026', time: '09:00', room: '', label: 'Судебное заседание', result: 'Отложено' }], acts: [] }, { number: 'Д-1', courtNo: '2-1', stage: 'Первая инстанция', sinceDays: 36500, allPast: true, today: '2026-09-15' }).length === 2
    && buildEvents({ hearings: [{ date: '10.01.2024', time: '10:00', room: '', label: 'Судебное заседание', result: '' }], acts: [] }, { number: 'Д-1', courtNo: '2-1', stage: 'Первая инстанция', sinceDays: 45, today: '2026-09-15' }).length === 0);
  // ── v3.12: номер дела на реальной вёрстке ──
  t('v3.12: «Номер дела ~ материала» (ГАС)', parseCaseCard('<table><tr><td>Номер дела ~ материала</td><td>33-3331/2026 ~ М-100/2026</td></tr></table>').number === '33-3331/2026');
  t('v3.12: заголовок «ДЕЛО № …» без таблицы', parseCaseCard('<h2>ДЕЛО № 33-3331/2026</h2><table><tr><td>Судья</td><td>Сергеева</td></tr></table>').number === '33-3331/2026');
  t('v3.12: номера с буквами и арбитраж', parseCaseCard('<div>Номер дела</div><div>33а-512/2026</div>').number === '33а-512/2026' && parseCaseCard('<div>ДЕЛО № 8Г-12345/2026</div>').number === '8Г-12345/2026' && parseCaseCard('<div>Номер дела</div><div>А11-1234/2026</div>').number === 'А11-1234/2026');
  t('v3.12: нет номера — поле отсутствует', parseCaseCard('<div>Судья</div><div>Иванов</div>').number === undefined);
  t('категория с &rarr; читается со стрелкой', parseCaseCard('<div>Категория дела</div><div>Споры, связанные с имущественными правами &rarr; О взыскании</div>').category === 'Споры, связанные с имущественными правами → О взыскании');
  // ── v3.20: дело по УИД и любому номеру, стороны по строкам таблицы, жалобы (данные вымышленные; разметка кассации — по снимку) ──
  const C320 = `<html><head><title>Второй кассационный суд общей юрисдикции - Судебное делопроизводство</title></head><body>
<ul><li>ПРОИЗВОДСТВО</li><li>РАССМОТРЕНИЕ В НИЖЕСТОЯЩЕМ СУДЕ</li><li>ЖАЛОБЫ</li><li>УЧАСТНИКИ</li></ul>
<table><tr><td>Уникальный идентификатор дела</td><td>33RS0011-01-2025-004499-82</td></tr><tr><td>Номер дела</td><td>8Г-31317/2026</td></tr><tr><td>Дата поступления</td><td>07.10.2026</td></tr><tr><td>Судья-докладчик</td><td>Вымышленный Сергей Сергеевич</td></tr></table>
<table><tr><th>Вид лица, участвующего в деле</th><th>Фамилия / наименование</th><th>Перечень статей</th></tr><tr><td>Истец</td><td>ИП Вымышлова Е.А.</td><td></td></tr><tr><td>Ответчик</td><td>Громов Пётр Ильич</td><td></td></tr><tr><td>Представитель</td><td></td><td></td></tr></table>
<table><tr><td>Вышестоящий суд</td><td>Владимирский областной суд</td></tr><tr><td>Номер дела</td><td>33-2422/2026</td></tr><tr><td>Процессуальный статус</td><td>Взыскатель</td></tr></table>
<table><tr><td>Судебный акт #1 (Решения)</td><td>Апелляционное определение от 20.08.2026</td></tr></table>
<table><tr><th>Дата поступления</th><th>Процессуальный статус заявителя</th><th>Лицо подавшее жалобу (заявитель)</th><th>Дата передачи жалобы на изучение</th><th>С истребованием дела</th><th>Дата опр. об оставл. жалобы без движения / напр. уведомления</th><th>Срок для устранения недостатков</th><th>Дата поступления исправленной жалобы</th><th>Дата вынесения определения по итогам изучения</th></tr>
<tr><td>05.10.2026</td><td>Истец</td><td>ИП Вымышлова Е.А.</td><td>08.10.2026</td><td>Да</td><td>09.10.2026</td><td>30.10.2026</td><td></td><td></td></tr></table></body></html>`;
  const cd320 = parseCaseCard(C320);
  t('v3.20: стороны только из строки таблицы — роль без имени не берёт ячейку соседней таблицы', cd320.parties.map(p => p.role + ':' + p.name).join('; ') === 'Истец:ИП Вымышлова Е.А.; Ответчик:Громов Пётр Ильич');
  t('v3.20: карточка кассации — номер, УИД, судья-докладчик, дата поступления', cd320.number === '8Г-31317/2026' && cd320.uid === '33RS0011-01-2025-004499-82' && cd320.judge === 'Вымышленный Сергей Сергеевич' && cd320.registered === '2026-10-07');
  const cmp320 = parseComplaints(C320);
  t('v3.20: вкладка «Жалобы» кассации прочитана по заголовкам столбцов', cmp320.length === 1 && cmp320[0].date === '2026-10-05' && cmp320[0].by === 'ИП Вымышлова Е.А.' && cmp320[0].status === 'Истец' && cmp320[0].noMotion === '2026-10-09' && cmp320[0].fixDue === '2026-10-30' && cmp320[0].toStudy === '2026-10-08' && cmp320[0].withCase === 'Да');
  const cev = buildComplaintEvents(cmp320, { number: 'Д-61/2026', uid: '33RS0011-01-2025-004499-82', courtNo: '8Г-31317/2026', stage: 'Кассация', url: 'https://x' });
  t('v3.20: событие complaint — заголовок с состоянием, инстанция, ключ по УИД', cev.length === 1 && cev[0].eventType === 'complaint' && cev[0].date === '2026-10-05' && cev[0].crmNumber === 'Д-61/2026'
    && cev[0].title === 'Подана кассационная жалоба 05.10.2026 — ИП Вымышлова Е.А. · оставлена без движения 09.10.2026, срок устранения до 30.10.2026' && JSON.parse(cev[0].raw).inst === 'Кассация' && JSON.parse(cev[0].raw).fixDue === '2026-10-30' && cev[0].externalId.startsWith('cmp:33RS0011-01-2025-004499-82:'));
  const F320 = '<html><head><title>Ковровский городской суд</title></head><body><div>Дело № 2-67/2026</div><div>ОБЖАЛОВАНИЕ РЕШЕНИЙ, ОПРЕДЕЛЕНИЙ (ПОСТ.)</div><table><tr><th>Вид жалобы (представления)</th><th>Дата поступления жалобы (представления)</th><th>Кем подана жалоба (представление)</th><th>Результат рассмотрения жалобы</th><th>Дата направления дела в вышестоящий суд</th></tr><tr><td>Апелляционная жалоба</td><td>12.07.2026</td><td>Громов П.И.</td><td>Передано в апелляцию</td><td>25.07.2026</td></tr></table><table><tr><th>Вид лица</th><th>Лицо</th></tr><tr><td>ОТВЕТЧИК</td><td>Громов Пётр Ильич</td></tr></table></body></html>';
  const fc320 = parseComplaints(F320), fev320 = buildComplaintEvents(fc320, { number: 'Д-61/2026', uid: '', courtNo: '2-67/2026', stage: 'Первая инстанция', url: 'https://x' });
  t('v3.20: «Обжалование решений» первой инстанции — апелляционная жалоба, кто подал, результат, направление дела', fc320.length === 1 && fc320[0].kind === 'Апелляционная жалоба' && fc320[0].by === 'Громов П.И.' && fc320[0].sentUp === '2026-07-25' && fev320[0].title === 'Подана апелляционная жалоба 12.07.2026 — Громов П.И. · Передано в апелляцию · дело направлено в вышестоящий суд 25.07.2026' && JSON.parse(fev320[0].raw).inst === 'Апелляция');
  t('v3.20: строка таблицы жалоб не становится стороной; стороны первой инстанции читаются', parseCaseCard(F320).parties.map(p => p.role + ':' + p.name).join() === 'Ответчик:Громов Пётр Ильич');
  t('v3.20: дело узнано по УИД / по номеру другой инстанции / не узнано', pageMatchesCase(C320, { courtNo: '2-67/2026' }, { uid: '33RS0011-01-2025-004499-82' }).byUid === true && pageMatchesCase(C320, { courtNo: '2-67/2026' }, { uid: '', numbers: ['33-2422/2026'] }).byOther === '33-2422/2026'
    && pageMatchesCase(C320, { courtNo: '2-67/2026' }, { uid: '77RS0001-01-2026-000001-01', courtNoApp: '33-1/2026' }).ok === false && pageMatchesCase(C320, { courtNo: '8Г-31317/2026' }, {}).ok === true && pageMatchesCase(C320, { courtNo: '' }, {}).ok === true);
  t('v3.20: номера с буквами на странице', pageCaseNumbers(C320).includes('8Г-31317/2026') && pageCaseNumbers(C320).includes('33-2422/2026') && pageCaseNumbers('<div>Дело № 33а-512/2026 и А11-1234/2026</div>').join() === '33а-512/2026,А11-1234/2026');
  // ── v3.21: жалобы в дайджесте без имён ──
  const dt321 = cmpDigestText(cev[0]);
  t('v3.21: строка жалобы для дайджеста — без имени, со статусом заявителя и состоянием', dt321 === 'подана кассационная жалоба 05.10 (истец) · оставлена без движения 09.10.2026, срок устранения до 30.10.2026' && !dt321.includes('Вымышлова'));
  const snap321 = snapshotOf(cev, '2026-10-10T00:00:00Z');
  t('v3.21: слепок хранит состояние жалобы', snap321.items[cev[0].externalId].s === '2026-10-09|2026-10-30|||||' && snap321.items[cev[0].externalId].k === 'complaint');
  const cevUpd = buildComplaintEvents([{ ...cmp320[0], fixed: '2026-10-20' }], { number: 'Д-61/2026', uid: '33RS0011-01-2025-004499-82', courtNo: '8Г-31317/2026', stage: 'Кассация', url: 'https://x' });
  const dd321 = diffEvents(snap321, cevUpd.concat(fev320), '2026-10-21');
  t('v3.21: изменения — новая жалоба и жалоба с изменившимся состоянием', dd321.complaints.length === 2 && dd321.complaints.some(x => x.chg === true && x.c === '8Г-31317/2026') && dd321.complaints.some(x => x.chg === false && x.c === '2-67/2026') && diffCount(dd321) === 2);
  t('v3.21: то же состояние — изменения нет', diffEvents(snap321, cev, '2026-10-21').complaints.length === 0);
  const snapOld = { at: '2026-10-10T00:00:00Z', items: { [cev[0].externalId]: { d: '2026-10-05', t: cev[0].title, r: '', k: 'complaint', c: '8Г-31317/2026' } } };
  t('v3.21: слепок прежней версии без состояния — изменение не выдумывается', diffEvents(snapOld, cevUpd, '2026-10-21').complaints.length === 0);
  const ct321 = changesText(dd321).join('\n');
  t('v3.21: текст изменений — без имён, с номером дела', ct321.includes('• жалоба (изменение): № 8Г-31317/2026 — подана кассационная жалоба 05.10 (истец) · оставлена без движения 09.10.2026, срок устранения до 30.10.2026 · исправленная жалоба 20.10.2026') && ct321.includes('• жалоба: № 2-67/2026 — подана апелляционная жалоба 12.07 · Передано в апелляцию · дело направлено в вышестоящий суд 25.07.2026') && !ct321.includes('Вымышлова') && !ct321.includes('Громов'));
  const dg321 = buildDigest(cev, { added: 1, updated: 0 }, '2026-10-07T04:31:00.000Z', 'changes');
  t('v3.21: раздел «Жалобы за 3 дня» в дайджесте без имени', dg321.includes('Жалобы за 3 дня:') && dg321.includes('• № 8Г-31317/2026 — подана кассационная жалоба 05.10 (истец) · оставлена без движения 09.10.2026') && !dg321.includes('Вымышлова'));
  t('v3.21: жалоба старше 3 дней в раздел не попадает', !buildDigest(cev, { added: 1 }, '2026-10-20T04:31:00.000Z', 'changes').includes('Жалобы за 3 дня'));
  const dg321c = buildDigest([], { added: 0, updated: 0 }, '2026-10-21T04:31:00.000Z', 'changes', dd321);
  t('v3.21: новая жалоба сама запускает дайджест (режим changes)', dg321c.includes('Изменения с прошлого сбора (2)') && dg321c.includes('• жалоба: № 2-67/2026'));
  t('v3.21 (урок 156): ярлыки «Номер дела», «Дата поступления», «Суд» именем не считаются, фамилии с теми же буквами — считаются', PARTY_NOT_NAME.test('Номер дела') && PARTY_NOT_NAME.test('Дата поступления') && PARTY_NOT_NAME.test('Суд') && PARTY_NOT_NAME.test('Результат рассмотрения') && !PARTY_NOT_NAME.test('Судакова Анна Петровна') && !PARTY_NOT_NAME.test('Номеров Пётр Ильич') && !PARTY_NOT_NAME.test('Датаев Р. Р.'));
  t('v3.21 (урок 156): роль без имени перед ярлыком «Номер дела» не даёт участника', parseCaseCard('<html><body><table><tr><td>Представитель</td><td>Номер дела</td><td>33-1/2026</td></tr><tr><td>Истец</td><td>Громов Пётр Ильич</td></tr></table></body></html>').parties.map(p => p.role + ':' + p.name).join() === 'Истец:Громов Пётр Ильич');
  t('v3.21: возвращённая жалоба — в хвосте состояния и в заголовке события', cmpTail({ returned: '2026-10-12' }).join() === 'возвращена 12.10.2026' && buildComplaintEvents([{ ...cmp320[0], returned: '2026-10-12' }], { number: 'Д-61/2026', uid: '', courtNo: '8Г-31317/2026', stage: 'Кассация', url: '' })[0].title.endsWith(' · возвращена 12.10.2026') && cmpStateOf({ returned: '2026-10-12' }) === '||||||2026-10-12');
  // ── v3.22: вид жалобы в ключе события ──
  const two322 = buildComplaintEvents([{ ...fc320[0], kind: 'Апелляционная жалоба' }, { ...fc320[0], kind: 'Частная жалоба' }], { number: 'Д-61/2026', uid: '', courtNo: '2-67/2026', stage: 'Первая инстанция', url: 'https://x' });
  t('v3.22 (аудит 157, A3): апелляционная и частная жалобы одного лица в один день — разные ключи, обе в слепке', two322.length === 2 && two322[0].externalId !== two322[1].externalId && Object.keys(snapshotOf(two322, '2026-10-10T00:00:00Z').items).length === 2);
  t('v3.22: изменение состояния жалобы ключ не меняет', buildComplaintEvents([{ ...fc320[0], noMotion: '2026-07-20', fixDue: '2026-08-01', result: 'Возвращена' }], { number: 'Д-61/2026', uid: '', courtNo: '2-67/2026', stage: 'Первая инстанция', url: 'https://x' })[0].externalId === fev320[0].externalId);
  t('v3.22: вид в ключе — без регистра и лишних пробелов; без вида — ключ 3.21', cmpKindKey({ kind: ' Частная  ЖАЛОБА ' }) === '|частная жалоба' && cmpKindKey({ kind: '' }) === '' && buildComplaintEvents([{ ...cmp320[0], kind: '' }], { number: 'Д-61/2026', uid: '33RS0011-01-2025-004499-82', courtNo: '8Г-31317/2026', stage: 'Кассация', url: 'https://x' })[0].externalId === cev[0].externalId);
  t('v3.23 (аудит 158, R1): поколение ключа в raw события жалобы', JSON.parse(two322[0].raw).keyVer === 2 && JSON.parse(cev[0].raw).keyVer === 2 && CMP_KEY_VER === 2);
  t('v3.24: pid ссылки сохраняется в перечне; событие с pid — proceedingId и ключ с |p:, без pid — без изменений', (() => {
    const sl = sanitizeLinksPack({ format: 'crm-advokat-links', cases: [{ number: 'Д-1', links: [{ url: 'https://x', stage: 'Апелляция', pid: 'pr-1' }, { url: 'https://y' }] }] });
    const a = pidMark({ externalId: 'flow:U:1' }, 'pr-1'), b = pidMark({ externalId: 'flow:U:1' }, '');
    return sl.cases[0].links[0].pid === 'pr-1' && sl.cases[0].links[1].pid === '' && a.proceedingId === 'pr-1' && a.externalId === 'flow:U:1|p:pr-1' && b.externalId === 'flow:U:1' && !('proceedingId' in b);
  })());
  t('v3.25: cpid ссылки текущего рассмотрения — proceedingId без смены ключа; pid важнее cpid', (() => {
    const a = pidMark({ externalId: 'flow:U:1' }, '', 'pr-cur'), b = pidMark({ externalId: 'flow:U:1' }, 'pr-par', 'pr-cur');
    const sl = sanitizeLinksPack({ format: 'crm-advokat-links', cases: [{ number: 'Д-1', links: [{ url: 'https://x', stage: 'Апелляция', cpid: 'pr-cur' }] }] });
    return a.proceedingId === 'pr-cur' && a.externalId === 'flow:U:1' && b.proceedingId === 'pr-par' && b.externalId === 'flow:U:1|p:pr-par' && sl.cases[0].links[0].cpid === 'pr-cur';
  })());
  t('v3.26: «Подготовка дела к рассмотрению» с результатом «Назначено судебное заседание» — не заседание; собеседование и заседание — заседания', (() => {
    const P = '<table><tr><td>Подготовка дела к рассмотрению</td><td>30.09.2026</td><td>10:18</td><td></td><td>Назначено судебное заседание</td></tr><tr><td>Судебное заседание</td><td>14.10.2026</td><td>09:30</td><td>3</td><td></td></tr><tr><td>Подготовка дела (собеседование)</td><td>01.10.2026</td><td>10:00</td><td></td><td></td></tr><tr><td>Подготовка материалов к судебному разбирательству</td><td>02.10.2026</td><td>11:00</td><td></td><td></td></tr></table>';
    return parseCasePage(P).hearings.map(h => h.date).join() === '14.10.2026,01.10.2026' && !isHearingLabel('Подготовка дела к рассмотрению') && isHearingLabel('Подготовка дела (собеседование)') && isHearingLabel('Беседа');
  })());
  t('v3.27: проверка сертификатов у процесса включена, послабления — только *.sudrf.ru', process.env.NODE_TLS_REJECT_UNAUTHORIZED === undefined && tls.DEFAULT_MIN_VERSION !== 'TLSv1' && !/SECLEVEL=0/.test(String(tls.DEFAULT_CIPHERS)) && tlsRelaxedFor('kovrovsky--wld.sudrf.ru') && tlsRelaxedFor('sudrf.ru') && !tlsRelaxedFor('functions.yandexcloud.net') && !tlsRelaxedFor('storage.yandexcloud.net') && !tlsRelaxedFor('advocate33.github.io') && !tlsRelaxedFor('evil-sudrf.ru') && !tlsRelaxedFor('mos-gorsud.ru') && !tlsRelaxedFor('api.telegram.org'));
  // ── v3.39: меню вкладок, карточка жалобы, акт апелляции ──
  const P339 = `<ul class='tabs'><li><a href='#'>ДЕЛО</a></li><li><a href='#'>ДВИЖЕНИЕ ДЕЛА</a></li></ul><script>w.write('<Table id=x>'+t.innerHTML+'</table>');</script><table><tr><th colspan=2>ДЕЛО</th></tr><tr><td>Дата поступления</td><td>01.02.2026</td></tr></table>
    <table><tr><th colspan=10>ДВИЖЕНИЕ ДЕЛА</th></tr><tr><td>Наименование события</td><td>Дата</td><td>Время</td><td>Место проведения</td><td>Результат события</td><td>Основание для выбранного результата события</td><td>Примечание</td><td>Дата размещения</td></tr><tr><td>Судебное заседание</td><td>08.07.2026</td><td>13:45</td><td>6</td><td>Вынесено решение</td><td>РЕШЕНИЕ оставлено БЕЗ ИЗМЕНЕНИЯ</td><td></td><td>10.07.2026</td></tr></table>
    <table><tr><th colspan=2>ЖАЛОБА № 1*</th></tr><tr><td>Вид жалобы (представления)</td><td>Апелляционная жалоба (на не вступивший в силу судебный акт)</td></tr><tr><td>Заявитель</td><td>ИСТЕЦ</td></tr><tr><td>Вышестоящий суд</td><td>Примерный областной суд</td></tr><tr><th colspan=2>---=== ДВИЖЕНИЕ ЖАЛОБЫ ===---</th></tr><tr><td colspan=2><table><thead><tr><td>Событие</td><td>Дата</td><td>Результат</td></tr></thead><tr><td>Регистрация жалобы (представления) в суде</td><td>13.04.2026</td><td></td></tr></table></td></tr><tr><td>Дата рассмотрения жалобы</td><td>10.07.2026</td></tr></table>`;
  const f339 = parseFlow(P339), c339 = parseComplaints(P339);
  t('v3.39: движение — из своей таблицы, а не после меню вкладок; акт апелляции — по основанию', f339.length === 1 && f339[0].date === '08.07.2026' && flowActKind(f339[0].title, f339[0].result, 'Апелляция', f339[0].basis) === 'appeal');
  t('v3.39: карточка жалобы; «Дата рассмотрения жалобы» — не заседание', c339.length === 1 && c339[0].date === '2026-04-13' && c339[0].status === 'ИСТЕЦ' && c339[0].upCourt === 'Примерный областной суд' && parseCasePage(P339).hearings.map(h => h.date).join() === '08.07.2026');
  t('v3.39: мотивированный акт апелляции — не решение первой инстанции', flowActKind('Составлено мотивированное апелляционное определение в окончательной форме', '', 'Апелляция') === 'fullAppeal');
  t('v3.40: контрольные числа ИНН', innCheck('7707083893') && !innCheck('7707083894') && !innCheck('0000000000') && !innCheck('123'));
  t('v3.40: день сводки — московский', buildDigest([], { added: 0, updated: 0 }, '2026-12-16T22:30:00.000Z', 'always').includes('17.12.2026'));
  { const W = Array.from({ length: 30 }, (_, i) => ({ number: 'Д-' + i, links: [{ url: 'https://a--wld.sudrf.ru/x?i=' + i }] })), old = {}, n = {};
    for (let i = 0; i < 28; i++) { const day = new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10); for (const c of weeklyDue(W, old, day)) { n[c.number] = (n[c.number] || 0) + 1; old[h8(c.links[0].url)] = { ok: day, tried: day }; } }
    t('v3.41: за четыре недели каждое завершённое дело — ровно четыре раза', Object.keys(n).length === 30 && Object.values(n).every(x => x === 4)); }
  console.log(`коллектор: ${pass}/${pass + fail}`);
  process.exit(fail ? 1 : 0);
}

// ═══════════════ ОБЛАЧНЫЙ РЕЖИМ: функция Яндекс Облака ═══════════════
// Точка входа задаётся файлом-мостиком index.js (CommonJS → ESM):
//   module.exports.handler = async (e, c) => (await import('./collector-sud.mjs')).handler(e, c);
const ENV = process.env;
const LINKS_KEY = ENV.LINKS_KEY || 'collector/links.json';
const STATUS_KEY = ENV.STATUS_KEY || 'collector/status.json';
const STATE_KEY = ENV.STATE_KEY || 'collector/state.json'; // v3.4: слепок прошлого прогона
function fnCfg() {
  return { bridge: String(ENV.BRIDGE_URL || '').trim(), secret: String(ENV.BRIDGE_SECRET || '').trim(), // v3.15: без пробелов и переносов строк

    delayMs: Number(ENV.DELAY_MS) || 1500, sinceDays: Number(ENV.SINCE_DAYS) || 45,
    timeoutMs: Number(ENV.TIMEOUT_MS) || 25000, parallel: !Number(ENV.PARALLEL) || Number(ENV.PARALLEL) === 3 ? 5 : Number(ENV.PARALLEL),
    sudodeloApiKey: ENV.SUDODELO_API_KEY || '', sudodeloApiUrl: ENV.SUDODELO_API_URL || '', sudodeloAutocreate: ENV.SUDODELO_AUTOCREATE }; // v3.5
}
async function iamToken(context) {
  const t = context && context.token && (context.token.access_token || context.token.accessToken);
  if (t) return t;
  // v3.19: с пределом ожидания
  const r = await fetchT('http://169.254.169.254/computeMetadata/v1/instance/service-accounts/default/token',
    { headers: { 'Metadata-Flavor': 'Google' } }, 5000);
  if (!r.ok) throw new Error('IAM-токен недоступен: назначьте функции сервисный аккаунт');
  return (jsonOf(r.text) || {}).access_token;
}
const s3url = key => `https://storage.yandexcloud.net/${ENV.BUCKET}/${key}`;
// v3.19: бакет — с пределом ожидания 30 с
async function s3get(key, iam) {
  const r = await fetchT(s3url(key), { headers: { Authorization: 'Bearer ' + iam } }, 30000);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('бакет: HTTP ' + r.status + ' при чтении ' + key);
  return r.text;
}
async function s3put(key, body, iam) {
  const r = await fetchT(s3url(key), { method: 'PUT',
    headers: { Authorization: 'Bearer ' + iam, 'Content-Type': 'application/json; charset=utf-8' }, body }, 30000);
  if (!r.ok) throw new Error('бакет: HTTP ' + r.status + ' при записи ' + key);
}

// v3.24: событие ссылки рассмотрения дела — с его id (программа относит событие к этому рассмотрению); ключ — с id, чтобы события двух
// рассмотрений одного дела (один УИД, один номер в программе) не сливались. Без pid событие не меняется (ключи 3.23).
function pidMark(e, pid, cpid) {
  const p = String(pid || '').trim();
  // v3.25: ссылка текущего рассмотрения — только id рассмотрения, ключ события прежний
  if (!p) { const cp = String(cpid || '').trim(); if (cp && e) e.proceedingId = cp; return e; }
  if (!e) return e;
  e.proceedingId = p; e.externalId = String(e.externalId) + '|p:' + p; return e;
}
// В облако уходят только реквизиты дел и ссылки — ФИО и любые лишние поля отсекаются
function sanitizeLinksPack(pack) {
  if (!pack || pack.format !== 'crm-advokat-links' || !Array.isArray(pack.cases)) return null;
  return {
    format: 'crm-advokat-links', v: pack.v || pack.version || 1,
    exportedAt: pack.exportedAt || new Date().toISOString(),
    cases: cleanCases(pack.cases),
    weekly: cleanCases(Array.isArray(pack.weekly) ? pack.weekly : []).slice(0, 60),
    matWatch: cleanMat(pack.matWatch)
  };
}
function cleanCases(list) {
  return list.filter(c => c && typeof c === 'object').map(c => ({
      number: String(c.number || ''), uid: String(c.uid || ''), stage: String(c.stage || ''),
      courtNo: String(c.courtNo || ''), courtNoApp: String(c.courtNoApp || ''), courtNoCass: String(c.courtNoCass || ''),
      links: (Array.isArray(c.links) ? c.links : []).map(l => ({
        url: String(l.url || ''), stage: String(l.stage || ''), courtNo: String(l.courtNo || ''), pid: String(l.pid || '').slice(0, 80), cpid: String(l.cpid || '').slice(0, 80), mat: l.mat ? '1' : '' }))
    })).filter(c => c.links.length);
}
// v3.41: какие завершённые дела обойти сейчас: удачного обхода не было семь дней. Не удалось — повтор на следующий день; дольше всех ждущие —
// первыми; за запуск — немного, чтобы не теснить дела в работе. old — { <ссылка>: { ok, tried, items } } из слепка
function weeklyDue(list, old, dayISO) {
  const D = x => Date.parse(x + 'T00:00:00Z') / 86400000, w = c => old[h8(c.links[0].url)] || {}, at = c => w(c).tried || w(c).ok || '';
  return list.filter(c => w(c).tried !== dayISO && !(w(c).ok && D(dayISO) - D(w(c).ok) < 7))
    .sort((a, b) => at(a).localeCompare(at(b))).slice(0, Math.max(5, Math.ceil(list.length / 7) + 2)).map(c => ({ ...c, wk: true }));
}

// Разбор события функции: таймер-триггер или HTTP (тело бывает в base64)
function decodeFnEvent(event) {
  const ev = event || {};
  if (Array.isArray(ev.messages) && ev.messages.length && !ev.httpMethod)
    return { kind: 'timer', action: 'collect', secret: '', body: {} };
  let raw = ev.body || '';
  if (ev.isBase64Encoded && raw) { try { raw = Buffer.from(raw, 'base64').toString('utf8'); } catch (e) { raw = ''; } }
  let body = {};
  if (raw) { try { body = JSON.parse(raw); } catch (e) { body = {}; } }
  const q = ev.queryStringParameters || {};
  // v3.19: код — только из тела запроса; код в адресе отмечается (secretInUrl) и не принимается
  return { kind: 'http', method: ev.httpMethod || 'POST',
    action: body.action || q.action || '', secret: typeof body.secret === 'string' ? body.secret : '', secretInUrl: !!q.secret, body };
}
// v3.19: сравнение кода без утечки по времени — отпечатки SHA-256 одинаковой длины
function secretOk(given) {
  const want = String(ENV.SECRET || '');
  if (!want || typeof given !== 'string' || !given) return false;
  const a = crypto.createHash('sha256').update(given, 'utf8').digest(), b = crypto.createHash('sha256').update(want, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}
const fnResp = (code, obj) => ({ statusCode: code,
  headers: { 'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' }, // v3.2: preflight из браузера CRM
  body: JSON.stringify(obj) });

// ── v3.3: Telegram-дайджест ──
// v3.40 (A30): день сводки — московский: ночной запуск с 00:00 до 03:00 брал вчерашнюю дату UTC
const mskDay = iso => new Date((iso ? Date.parse(iso) : Date.now()) + 3 * 3600e3).toISOString().slice(0, 10);
// Текст дайджеста из собранных событий и статуса. Без ФИО: номера дел, суды, даты — то же, что шлёт сама CRM.
function buildDigest(events, status, nowISO, mode, diff) {
  const today = mskDay(nowISO);
  const plus = n => { const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const ru = iso => iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}` : '';
  const soon = plus(3), recent = plus(-3);
  const hearings = events.filter(e => e.eventType === 'hearing' && e.date >= today && e.date <= soon)
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.title).localeCompare(String(b.title)));
  const flow = events.filter(e => e.eventType === 'caseflow' && e.date >= recent && e.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date));
  const changed = (status.added || 0) + (status.updated || 0);
  const errors = status.failedCount || 0;
  const dc = diffCount(diff);
  if (mode !== 'always' && !hearings.length && !changed && !errors && !dc) return '';
  const lines = [`⚖ Сбор судов · ${ru(today)}.${today.slice(0, 4)}`];
  lines.push(`Событий ${events.length} · новых ${status.added || 0} · обновлено ${status.updated || 0}${status.partial ? ' · ещё не пройдено ссылок: ' + (status.left || 0) : ''}`);
  if (dc) { lines.push('', `Изменения с прошлого сбора (${dc}):`); lines.push(...changesText(diff)); } // v3.4
  if (hearings.length) {
    lines.push('', 'Заседания в ближайшие 3 дня:');
    hearings.slice(0, 12).forEach(e => { const raw = safeJson(e.raw); lines.push(`• ${ru(e.date)} ${e.courtNo ? '№ ' + e.courtNo : ''}${raw.time ? ' ' + raw.time : ''}${raw.room ? ' зал ' + raw.room : ''}${e.judge ? ' · ' + e.judge : ''}`.replace(/\s+/g, ' ')); });
    if (hearings.length > 12) lines.push(`… и ещё ${hearings.length - 12}`);
  }
  if (flow.length) {
    lines.push('', 'Движение дела за 3 дня:');
    flow.slice(0, 10).forEach(e => { const raw = safeJson(e.raw); lines.push(`• ${ru(e.date)} ${e.courtNo ? '№ ' + e.courtNo + ' — ' : ''}${e.title}${raw.result ? ' → ' + raw.result : ''}`); });
    if (flow.length > 10) lines.push(`… и ещё ${flow.length - 10}`);
  }
  // v3.21: жалобы, поступившие за 3 дня (по дате поступления) — без имён; новые и изменившиеся жалобы — в разделе изменений
  const cmps = events.filter(e => e.eventType === 'complaint' && e.date >= recent && e.date <= today).sort((a, b) => b.date.localeCompare(a.date));
  if (cmps.length) {
    lines.push('', 'Жалобы за 3 дня:');
    cmps.slice(0, 10).forEach(e => lines.push(`• ${e.courtNo ? '№ ' + e.courtNo + ' — ' : ''}${cmpDigestText(e)}`));
    if (cmps.length > 10) lines.push(`… и ещё ${cmps.length - 10}`);
  }
  if (errors) {
    lines.push('', `Ошибок: ${errors}`);
    (status.failed || []).slice(0, 3).forEach(f => lines.push(`• ${f.number || ''} (${f.stage || ''}): ${f.err || ''}`));
  }
  let text = lines.join('\n');
  if (text.length > 3900) text = text.slice(0, 3880) + '\n…';
  return text;
}
function safeJson(t) { try { return JSON.parse(t || '{}') || {}; } catch (e) { return {}; } }
async function tgSend(text) {
  // v3.19: с пределом ожидания 15 с; адрес с токеном в текст ошибки не попадает (только имя сайта)
  const r = await fetchT(`https://api.telegram.org/bot${ENV.TG_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: ENV.TG_CHAT, text, disable_web_page_preview: true })
  }, 15000);
  const j = jsonOf(r.text);
  if (!j || !j.ok) throw new Error('Telegram: ' + (j && j.description ? j.description : 'HTTP ' + r.status));
}

const fnLeft = context => { try { const n = Number(context.getRemainingTimeInMillis()); return n > 0 ? n : Infinity; } catch (e) { return Infinity; } };
// v3.43: сбор частями. Начатый не позже CHAIN_MS назад и не законченный сбор продолжается: ссылки, пройденные с его начала, не повторяются.
// Функция сама себя не вызывает: когда вызвавший отключается, Облако прерывает запуск (проверено 17.12.2026)
const CHAIN_MS = 3 * 3600000;
async function chainOf(iam) {
  try { const x = JSON.parse(await s3get(STATUS_KEY, iam) || 'null'), age = x && x.chain ? Date.now() - Date.parse(x.chain) : NaN; return x && x.ok && !x.noState && age >= 0 && age < CHAIN_MS ? x : null; }
  catch (e) { console.log('прежний статус не прочитан: ' + errText(e)); return null; }
}
async function cloudCollect(context, reason, opt) {
  const started = Date.now();
  const iam = await iamToken(context);
  // таймер продолжает только сбор, начатый таймером; программа (cont) — любой незаконченный
  let part = await chainOf(iam); if (part && !(reason === 'timer' ? part.auto : opt && opt.cont)) part = null;
  const rawLinks = await s3get(LINKS_KEY, iam);
  if (!rawLinks) return { ok: false, error: 'нет списка дел: пришлите его действием linksput или положите файл ' + LINKS_KEY + ' в бакет' };
  let pack = null;
  try { pack = sanitizeLinksPack(JSON.parse(rawLinks)); } catch (e) {}
  if (!pack) return { ok: false, error: 'список дел неверного формата (ожидается выгрузка CRM format=crm-advokat-links)' };
  // v3.41: слепок читается до сбора: по нему выбираются недельные дела. Не прочитан — недельных не обходим и слепок не перезаписываем
  let prevState = null, stateBad = false; // v3.4
  try { const rs = await s3get(STATE_KEY, iam); try { prevState = rs ? JSON.parse(rs) : null; } catch (e) { console.log('слепок испорчен, начинается новый'); } } catch (e) { stateBad = true; console.log('слепок не прочитан: ' + errText(e)); }
  const dayNow = mskDay(), prevItems = (prevState && prevState.items) || {}, daily = new Set(pack.cases.flatMap(c => c.links.map(l => l.url))), wkOld = {};
  pack.weekly = pack.weekly.filter(c => !daily.has(c.links[0].url));
  for (const c of pack.weekly) {
    const u = h8(c.links[0].url), was = prevState && prevState.weekly && prevState.weekly[u]; if (was) { wkOld[u] = was; continue; }
    // дело только что перешло из ежедневных: известное о нём — из обычного слепка, иначе прежняя жалоба пришла бы новостью
    const own = Object.entries(prevItems).filter(([, it]) => it.u === u); if (own.length) wkOld[u] = { ok: mskDay(prevState.at), items: Object.fromEntries(own) };
  }
  if (part && !(prevState && prevState.run === part.at)) part = null;
  if (part && !(part.left > 0)) {
    const seen0 = prevState.seen || {}, off = new Set((part.offHosts || []).map(x => x.host)), noSd = !sdCfg(fnCfg());
    const fresh = pack.cases.some(c => c.links.some(l => { const kind = hostKind(l.url); return kind !== 'bad' && !(kind === 'kad' && noSd) && !off.has(hostOf(l.url)) && !seen0[seenKey(c, l)]; }));
    if (!fresh) { console.log('Список уже пройден: сбор от ' + part.chain); return part; }
  }
  const since = part ? part.chain : '', daily0 = pack.cases.length;
  // недельные дела: вся цепочка обходит столько, сколько отобрал её первый запуск
  const due = (reason === 'timer' || part && part.auto) && !stateBad ? weeklyDue(pack.weekly, wkOld, dayNow).slice(0, part ? Math.max(0, (Number(part.wkPlan) || 0) - (Number(part.wkTried) || 0)) : 60) : [];
  pack.cases = pack.cases.concat(due);
  // v3.18: перечень пуст — дел для обхода нет: состояние ok, на сервер ничего не уходит, слепок прежний
  if (!pack.cases.length) {
    const status = { ok: true, state: 'ok', stateText: pack.weekly.length ? 'сейчас обходить нечего: завершённые дела проверяются раз в неделю' : 'дел для обхода нет: перечень пуст (все дела сняты с наблюдения)', at: new Date().toISOString(), reason, tookMs: Date.now() - started,
      collectorVer: COLLECTOR_VER, cases: 0, pages: 0, flowRows: 0, events: 0, sent: 0, added: 0, updated: 0, blocked: 0, kadSkipped: 0, unparsed: 0, failedCount: 0, failed: [], partial: false, changes: 0, changesList: [], weekly: pack.weekly.length, weeklyDone: 0 };
    try { await s3put(STATUS_KEY, JSON.stringify(status, null, 1), iam); } catch (e) { console.log('статус не записан в бакет: ' + (e.message || e)); }
    console.log('Сбор: перечень дел пуст — обходить нечего');
    return status;
  }
  const cfg = fnCfg();
  if (!cfg.bridge || !cfg.secret) return { ok: false, error: 'не заданы BRIDGE_URL / BRIDGE_SECRET в переменных функции' };
  // v3.43: сколько осталось у самой функции (таймаут в Облаке бывает и меньше 10 минут) — с запасом на отправку событий и запись состояния
  const rest = fnLeft(context), deadline = started + Math.min(Number(opt && opt.budgetMs) || Number(ENV.BUDGET_MS) || 480000, Math.max(rest * 0.5, rest - 90000));
  cfg.graceMs = Math.max(1, Math.min(40000, rest * 0.2));
  const logf = m => console.log(m);
  logf(`Старт облачного сбора (${reason}, коллектор v${COLLECTOR_VER}): дел ${pack.cases.length}`);
  // v3.42: seen — когда ссылку обходили в последний раз. Заседание в ближайшие NEAR_DAYS дня — первыми, но раз в день: иначе при нехватке
  // времени они вытесняли бы остальных; дальше — кто ждёт дольше, ни разу не пройденные — раньше всех
  const seenOld = (prevState && prevState.seen) || {}, near = new Set(), nearTo = new Date(Date.parse(dayNow + 'T00:00:00Z') + NEAR_DAYS * 86400000).toISOString().slice(0, 10);
  for (const it of Object.values(prevItems)) if (it.k === 'hearing' && it.u && it.d >= dayNow && it.d <= nearTo) near.add(it.u);
  pack.order = (c, l) => { const u = h8(l.url), at = c.wk ? (wkOld[u] && wkOld[u].tried) || '' : seenOld[seenKey(c, l)] || ''; return (near.has(u) && (!at || mskDay(at) !== dayNow) ? '0' : '1') + at; };
  // v3.43: продолжение — без ссылок, пройденных с начала цепочки: иначе обход шёл бы по кругу
  if (since) pack.done = (c, l) => (c.wk ? '' : seenOld[seenKey(c, l)] || '') >= since;
  // прежние части этой же цепочки: их итоги складываются с нынешними — иначе последняя часть выдала бы частичный сбор за полный
  if (part) pack.dead = part.dead;
  pack.akts = (prevState && prevState.akts) || {};
  const { events, stats } = await collectRun(pack, cfg, logf, deadline), P = k => (part && Number(part[k])) || 0, ownFailed = stats.failed;
  if (part) {
    for (const [k, f] of [['pages', 'pages'], ['flowRows', 'flowRows'], ['blocked', 'blocked'], ['unparsed', 'unparsed'], ['failed', 'failedCount'], ['linkMismatch', 'linkMismatch'], ['kadViaSudodelo', 'kadViaSudodelo'], ['kadCreated', 'kadCreated'], ['actTexts', 'actTexts'], ['actTextErrors', 'actTextErrors'], ['judgeDays', 'judgeDays']]) stats[k] = (Number(stats[k]) || 0) + P(f);
    stats.errors = (part.failed || []).concat(stats.errors).slice(0, 20); stats.cases = daily0 + due.length + P('wkTried');
  }
  // v3.41: у недельных дел свой слепок: иначе каждую неделю известное приходило бы «изменениями». Первый обход — известно всё, кроме жалоб
  const isWk = e => stats.wk.has(e.externalId), wkNew = {}, wkKeep = {};
  for (const e of events) if (isWk(e)) { const u = stats.src.get(e.externalId); (wkNew[u] = wkNew[u] || []).push(e); }
  // страница прочитана без таблицы жалоб (запасной источник) — известные жалобы остаются в слепке
  const wkCmp = u => Object.fromEntries(Object.entries((wkOld[u] && wkOld[u].items) || {}).filter(([, it]) => it.k === 'complaint'));
  for (const c of pack.weekly) { const u = h8(c.links[0].url); if (stats.wkOk.has(u) && !stats.wkTried.has(u)) wkKeep[u] = { ...wkOld[u], items: { ...wkCmp(u), ...snapshotOf(wkNew[u] || [], '').items } }; else if (stats.wkOk.has(u)) wkKeep[u] = { ok: dayNow, tried: dayNow, items: { ...wkCmp(u), ...snapshotOf(wkNew[u] || [], '').items } }; else if (stats.wkTried.has(u)) wkKeep[u] = { ...wkOld[u], tried: dayNow }; else if (wkOld[u]) wkKeep[u] = wkOld[u]; }
  const wkItems = Object.assign({}, ...Object.keys(wkNew).map(u => (wkOld[u] && wkOld[u].items) || snapshotOf(wkNew[u].filter(e => e.eventType !== 'complaint'), '').items));
  const curItems = snapshotOf(events.filter(e => !isWk(e)), '', stats.src).items;
  // v3.42: первый сбор неполный — ссылки, до которых он не дошёл (pending), при первом обходе новостей не дают, как и весь первый сбор
  const pendOld = new Set((prevState && prevState.pending) || []);
  const base = Object.keys(prevItems).length ? { ...Object.fromEntries(Object.entries(curItems).filter(([, it]) => pendOld.has(it.u))), ...prevItems } : curItems; // обычные дела без слепка — как прежде, без «изменений»
  // v3.42: непройденная или не прочитанная (сайт не ответил) ссылка — не «исчезнувшее заседание»: её прежние записи остаются известными.
  // Одна ссылка у двух дел считается прочитанной, когда прочитана у обоих
  const tasks = pack.cases.flatMap(c => c.wk ? [] : c.links.map(l => ({ u: h8(l.url), k: seenKey(c, l) }))), missU = new Set(tasks.filter(x => !stats.read.has(x.k)).map(x => x.u));
  const skipped = it => !!it.u && missU.has(it.u);
  const diff = diffEvents({ items: { ...(Object.keys(prevItems).length ? { '-': { k: '' } } : {}), ...Object.fromEntries(Object.entries(base).filter(([id, it]) => !skipped(it) || curItems[id])), ...wkItems } }, events, dayNow);
  let res = { sent: 0, added: 0, updated: 0 }, sendErr = '';
  if (events.length) { try { res = await sendEvents(cfg, events); } catch (e) { sendErr = String(e.message || e); } }
  const status = { ok: !sendErr, ...collectState(stats, sendErr), at: new Date().toISOString(), reason, tookMs: Date.now() - started + P('tookMs'), chain: since || new Date(started).toISOString(), auto: reason === 'timer' || !!(part && part.auto),
    collectorVer: COLLECTOR_VER, cases: stats.cases, pages: stats.pages, flowRows: stats.flowRows,
    events: events.length + P('events'), sent: (res.sent || 0) + P('sent'), added: (res.added || 0) + P('added'), updated: (res.updated || 0) + P('updated'),
    blocked: stats.blocked, kadSkipped: stats.kadSkipped, kadViaSudodelo: stats.kadViaSudodelo || 0, kadCreated: stats.kadCreated || 0, linkMismatch: stats.linkMismatch || 0, unparsed: stats.unparsed,
    actTexts: stats.actTexts || 0, actTextErrors: stats.actTextErrors || 0, judgeDays: stats.judgeDays || 0, // v3.29 (мелочь 14)
    failedCount: stats.failed, failed: stats.errors, partial: stats.partial, left: stats.left, off: stats.off, offHosts: stats.offHosts.slice(0, 20), dead: Object.fromEntries(Object.entries(stats.dead).filter(([, n]) => n > 0)), staleCount: 0, stale: [], // v3.42: left — непройденных ссылок; v3.43: off — отложено из-за сайта
    changes: diffCount(diff) + P('changes'), changesList: ((part && part.changesList) || []).concat(changesText(diff)).slice(0, 20), // v3.4
    weekly: pack.weekly.length, weeklyDone: stats.wkOk.size + P('weeklyDone'), wkPlan: part ? Number(part.wkPlan) || 0 : due.length, wkTried: stats.wkTried.size + P('wkTried'), // v3.41
    error: sendErr || undefined };
  // v3.16: слепок — только когда события доставлены; иначе недоставленные изменения считались бы уже известными
  // v3.41: сбор неполный — обычная часть прежняя, а пройденные недельные дела отмечаются, иначе их новости пришли бы ещё раз
  // v3.42: слепок обновляется по прочитанным ссылкам (прежде после неполного сбора их новости приходили ещё раз), записи остальных остаются
  const nextState = snapshotOf(events.filter(e => !isWk(e)), status.at, stats.src);
  nextState.items = { ...Object.fromEntries(Object.entries(prevItems).filter(([, it]) => it.u ? skipped(it) : stats.partial)), ...nextState.items };
  if (Object.keys(wkKeep).length) nextState.weekly = wkKeep;
  nextState.seen = {}; for (const x of tasks) { const at = stats.tried.get(x.k) || seenOld[x.k]; if (at) nextState.seen[x.k] = at; }
  // v3.43: wait — с какого времени ссылка не читается и почему; удачное чтение запись снимает. stale — дольше суток
  const waitOld = (prevState && prevState.wait) || {}, wait = {}, stale = [], noKad = !sdCfg(cfg);
  for (const c of pack.cases) if (!c.wk) for (const l of c.links) {
    const k = seenKey(c, l); if (stats.read.has(k) || wait[k] || (noKad && hostKind(l.url) === 'kad')) continue;
    const was = waitOld[k] || {};
    // ссылку уже обошёл прежний запуск этой цепочки — его запись остаётся
    if (pack.done && pack.done(c, l)) { if (!was.at) continue; wait[k] = was; } else wait[k] = { at: was.at || status.at, why: stats.why.get(k) || was.why || 'до ссылки не дошла очередь' };
    if (Date.parse(status.at) - Date.parse(wait[k].at) >= 24 * 3600000) stale.push({ number: c.number, stage: l.stage, since: wait[k].at, why: wait[k].why });
  }
  // v3.48: известные акты — по ссылкам перечня; непрочитанная ссылка держит прежнюю запись
  nextState.akts = {}; for (const c of pack.cases.concat(pack.weekly)) for (const l of c.links) { const k = seenKey(c, l), a = stats.akts.get(k) || pack.akts[k]; if (a) nextState.akts[k] = a; }
  nextState.run = status.at; nextState.wait = wait; stale.sort((a, b) => a.since < b.since ? -1 : 1); status.staleCount = stale.length; status.stale = stale.slice(0, 60);
  const pend = [...missU].filter(u => !Object.keys(prevItems).length || pendOld.has(u)); if (pend.length) nextState.pending = pend;
  if (stateBad) status.noState = 1;
  if (nextState && !sendErr && !stateBad) { try { await s3put(STATE_KEY, JSON.stringify(nextState, null, 1), iam); } catch (e) { status.noState = 1; console.log('слепок не записан в бакет: ' + (e.message || e)); } }
  try { await s3put(STATUS_KEY, JSON.stringify(status, null, 1), iam); }
  catch (e) { console.log('статус не записан в бакет: ' + (e.message || e)); }
  if (sendErr) console.log('✗ Отправка на /bridge не удалась: ' + sendErr);
  // v3.3: дайджест в Telegram — если заданы TG_TOKEN и TG_CHAT; TG_DIGEST=always шлёт и пустые сводки
  if (ENV.TG_TOKEN && ENV.TG_CHAT) {
    try { const text = buildDigest(events, part ? { ...status, added: res.added, updated: res.updated, failedCount: ownFailed } : status, status.at, part ? 'changes' : ENV.TG_DIGEST || 'changes', diff); if (text) { await tgSend(text); status.telegram = 'sent'; } else status.telegram = 'skipped'; }
    catch (e) { status.telegram = 'error: ' + (e.message || e); console.log('✗ ' + status.telegram); }
  }
  return status;
}

// v3.7: одна ссылка сразу — карточка и события (без бакета и /bridge; CRM применяет ответ сама)
// ═══ v3.13: API Assist — карточка дела ГАС «Правосудие» по ссылке, структурированным JSON ═══
// Документация: https://api-assist.com/documentation/sudrf-custom-api.txt. Ключ — только в переменных функции.
const AA = { key: String(ENV.API_ASSIST_KEY || '').trim(), mode: String(ENV.API_ASSIST_MODE || 'fallback').toLowerCase(), used: 0, errors: 0, lastError: '' };
const aaEnabled = () => !!AA.key && AA.mode !== 'off';
async function aaFetchCase(url, timeoutMs) {
  const api = 'https://service.api-assist.com/parser/sudrf_custom_api/?key=' + encodeURIComponent(AA.key) + '&url=' + encodeURIComponent(url);
  let last = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), timeoutMs || 25000);
    try {
      const r = await fetch(api, { signal: ctrl.signal }); const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { j = null; }
      if (r.status === 403 || (j && j.error)) { AA.errors++; AA.lastError = (j && j.error) || ('HTTP ' + r.status); throw new Error('API Assist: ' + AA.lastError + (j && j.error_code ? ' (' + j.error_code + ')' : '')); }
      if (j && j.success === 1) { AA.used++; return j; }
      last = j; // success = 0 или нераспознанный ответ — повтор через паузу
    } finally { clearTimeout(timer); }
    await sleep(3000);
  }
  AA.errors++; AA.lastError = 'источник не ответил'; throw new Error('API Assist: источник не ответил (success=0)' + (last && last.error ? ': ' + last.error : ''));
}
// JSON API Assist → те же структуры, что даёт разбор страницы (page, flow, card)
function aaToPage(j) {
  const kv = arr => { const o = {}; for (const x of (arr || [])) if (x && x.name) o[String(x.name).toLowerCase()] = String(x.value || '').trim(); return o; };
  const a = kv(j.attributes);
  const page = { hearings: [], acts: [], judge: a['судья'] || '' }, flow = [];
  for (const ev of (j.events || [])) {
    const e = kv(ev); const title = norm(e['наименование события'] || ''), date = (e['дата'] || '').match(RE_DATE); if (!title || !date) continue;
    const time = ((e['время'] || '').match(RE_TIME) || [])[0] || '', room = (e['зал судебного заседания'] || '').replace(/^зал\s*№?\s*/i, '').trim(), result = norm(e['результат события'] || ''), basis = norm(e['основание для выбранного результата события'] || '');
    flow.push({ title, date: date[1], time, result, basis });
    if (isHearingLabel(title)) page.hearings.push({ date: date[1], time, room, label: title, result });
  }
  const RE_NO = /(?:[АA]\d{2}|\d{1,2}[а-яёa-z]{0,2})[-–]\d{1,7}\/\d{4}/i;
  const card = { parties: [], uid: a['уникальный идентификатор дела'] || '', judge: a['судья'] || '', court: norm(j.court_title || ''), registered: '', category: a['категория дела'] || '' };
  const no = String(j.case_title || '').match(RE_NO); if (no) card.number = no[0].replace(/–/g, '-');
  const reg = (a['дата поступления'] || '').match(RE_DATE); if (reg) card.registered = isoOf(reg[1]) || '';
  for (const sd of (j.sides || [])) { const p = kv(sd); const name = p['фамилия / наименование'] || ''; if (name) card.parties.push({ role: p['вид лица, участвующего в деле'] || '', name, ...partyReqOf(p['инн'], p['кпп'], p['огрн'], p['огрнип']) }); } // v3.38: КПП, ОГРН/ОГРНИП; пустые не пишутся
  return { page, flow, card };
}
async function collectOne(body) {
  const url = String(body.url || '').trim(), courtNo = String(body.courtNo || '').trim(), number = String(body.number || '').trim(), stage = String(body.stage || 'Первая инстанция');
  // v3.20: УИД дела и все его номера — дело на странице узнаётся по ним, когда номера своей инстанции на странице нет
  const uidIn = String(body.uid || '').trim(), numbers = Array.isArray(body.numbers) ? body.numbers.map(x => String(x || '').trim()).filter(Boolean) : [];
  // v3.32 (O-166): ссылка материала или рассмотрения — id рассмотрения и признак материала, как у ссылок планового сбора (sanitizeLinksPack)
  const pid = String(body.pid || '').trim().slice(0, 80), cpid = String(body.cpid || '').trim().slice(0, 80), mat = !!body.mat;
  const kind = hostKind(url);
  if (kind === 'bad') return { ok: false, error: 'некорректная ссылка' };
  // v3.18 (урок 99): о СУДиДЕЛО — только когда ключ задан; без него называется путь, который действительно работает
  if (kind === 'kad') return { ok: false, error: (ENV.SUDODELO_API_KEY ? 'КАД Арбитр: карточка читается через СУДиДЕЛО при плановом сборе' : 'КАД Арбитр не отдаёт карточку дела скриптам — коллектор её не читает; карточку читает приложение для Android (кнопка «Карточка КАД» в деле)') };
  const timeoutMs = Number(ENV.TIMEOUT_MS) || 25000;
  let card, page, flow, via = 'сайт суда', cmp = [], match = null, akts = [], aktErr = 0, aktUid = '';
  const viaAA = async () => { const j = await aaFetchCase(url, timeoutMs); const m = aaToPage(j); card = m.card; page = m.page; flow = m.flow; via = 'API Assist'; }; // v3.13
  if (kind === 'sudrf' && aaEnabled() && AA.mode === 'primary') { try { await viaAA(); } catch (e) { /* ниже — сайт суда */ } }
  if (!page) {
    let r = null; try { r = await fetchPageRetry(url, timeoutMs, () => {}, 3000); } catch (e) { if (!(kind === 'sudrf' && aaEnabled())) throw e; }
    const down = courtDown(r); if (down && !(kind === 'sudrf' && aaEnabled())) return { ok: false, error: DOWN_TXT };
    const bad = !r || down || r.status >= 400 || pageBlocked(r.text);
    // v3.17: при расхождении назван номер со страницы; страница без номера дела — «не распознана»
    // v3.20: дело узнаётся по номеру своей инстанции, по УИД и по любому номеру дела из программы
    const pm = bad ? null : pageMatchesCase(r.text, { courtNo }, { uid: uidIn, numbers });
    if (pm && !pm.ok) { const found = pm.found; return found.length ? { ok: false, error: `ссылка ведёт на другое дело: на странице номер ${found.join(', ')}, а в деле ${pm.known.join(', ')}${uidIn ? ' (и УИД дела на странице нет)' : ''}`, mismatch: true, found } : { ok: false, error: `страница не распознана: на ней нет номера дела ${courtNo} — получено ${pageBrief(r)}`, unparsed: true }; }
    if (pm && (pm.byUid || pm.byOther)) match = { byUid: pm.byUid, byOther: pm.byOther, found: pm.found, link: courtNo };
    if (!bad && (kind === 'pskov' || kind === 'msport')) { const x = kind === 'msport' ? mspRead(r.text, r.url || url) : await pskRead(r.text, r.url || url, async u => { await sleep(500); return fetchPageSmart(u, timeoutMs, () => {}); }); mspOwnNo(x.card, courtNo); card = x.card; page = x.page; flow = x.flow; akts = x.akts; aktUid = parseUid(r.text) || ''; if (!card.number) return { ok: false, error: 'на странице нет карточки дела — откройте на сайте само дело и вставьте его адрес', unparsed: true }; }
    else if (!bad) { card = mosCard(parseCaseCard(r.text), url); page = parseCasePage(r.text); flow = parseFlow(r.text); cmp = parseComplaints(r.text); akts = aktList(r.text, kind, r.url, card, todayISO()); aktUid = parseUid(r.text) || ''; }
    if ((bad || (!page.hearings.length && !page.acts.length && !flow.length && !cmp.length)) && kind === 'sudrf' && aaEnabled() && AA.mode !== 'primary') { try { await viaAA(); } catch (e) { if (bad) return { ok: false, error: `сайт суда не отдал страницу (HTTP ${r ? r.status : '—'}); ${errText(e)}` }; } }
    else if (bad) return { ok: false, error: `сайт суда не отдал страницу (HTTP ${r ? r.status : '—'})` };
  }
  const full = body.full !== false; // v3.9: по умолчанию — вся история заседаний
  const ctx = { number, uid: card.uid || '', courtNo: courtNo || card.number || '', stage, url, sinceDays: full ? 36500 : 45, allPast: full, judge: page.judge || card.judge || '', court: card.court || '' };
  // v3.20: события жалоб; match — номер своей инстанции на странице не найден, дело узнано по УИД или другому номеру
  const today0 = todayISO(), events = [...buildEvents(page, { ...ctx, today: today0 }), ...buildFlowEvents(flow, ctx), ...buildComplaintEvents(cmp, ctx)];
  // v3.48: акты дела — все, с отметкой base и без текста; текст или файл — только у того, который просит программа (act — его externalId)
  if (akts.length) { const x = await aktEvents(akts, { ...ctx, pageNo: (card && card.number) || '', pageUid: aktUid }, { hand: true, want: aktWant(body.act), wantH: String(body.actH || ''), timeoutMs, pause: 500, logf: () => {} }); events.push(...x.events); aktErr = x.errors; }
  // v3.37 (Су3): список будущих заседаний — когда таблица заседаний на странице узнана
  if (page.hearings.length) events.push(hearListEvent([], ctx, today0));
  // v3.32: события ссылки рассмотрения — с его id (ключ «|p:<id>»), как в плановом сборе; v3.37 (Су5): общий номер — отметка дела
  const dupNo = body.dupNo === true || body.dupNo === '1';
  for (const e of events) { if (dupNo && !/^jd\|/.test(e.externalId)) e.externalId += '|n:' + h8(number); pidMark(e, pid, cpid); }
  { const hl = events.find(e => e.eventType === 'hearlist'); if (hl) { const r0 = JSON.parse(hl.raw); const fu = events.filter(e => e.eventType === 'hearing' && e.date >= today0).map(e => e.externalId); r0.ids = fu.slice(0, 100); if (fu.length > 100) r0.more = true; hl.raw = JSON.stringify(r0); hl.title = hl.title.replace(/\d+$/, String(r0.ids.length)); } }
  return Object.assign({ ok: true, card, events, hearings: page.hearings.length, flow: flow.length, complaints: cmp.length, via, ver: COLLECTOR_VER, matOk: true, ...(aktErr ? { aktErr } : {}) }, mat ? { mat: '1' } : {}, pid ? { pid } : {}, match ? { match } : {});
}
// v3.33 (O-178): контакты суда со страницы суда. Страница — по ссылке дела: sudrf.ru — «Общая информация», суды Москвы — страница суда,
// арбитражный суд — главная его сайта. Мировые судьи и kad.arbitr.ru не читаются (O-180), причина — в ответе.
const CI_TTL_MS = 30 * 24 * 3600 * 1000;
const CI_KEY = h => 'collector/courtinfo/' + crypto.createHash('sha256').update(h, 'utf8').digest('hex').slice(0, 32) + '.json';
function courtInfoPage(url) {
  let u = null; try { u = new URL(String(url || '').trim()); } catch (e) { return { err: 'некорректная ссылка' }; }
  if (!/^https?:$/.test(u.protocol) || netHostBad(u.hostname)) return { err: 'адрес не похож на сайт суда' };
  const h = u.hostname.toLowerCase().replace(/\.$/, ''), k = hostKind(u.href);
  if (hostIn(h, 'msudrf.ru') || hostIn(h, 'mos-sud.ru')) return { err: 'мировые судьи: контакты участка коллектор не читает — впишите их в карточку суда вручную' };
  if (k === 'sudrf') return { page: 'https://' + h + '/modules.php?name=info_court' };
  if (k === 'mos') {
    const seg = u.pathname.split('/').filter(Boolean);
    if (seg[0] === 'rs' && seg[1]) return { page: 'https://' + h + '/rs/' + seg[1] };
    if (seg[0] === 'mgs') return { page: 'https://' + h + '/mgs' };
    return { err: 'по ссылке не понятно, какой это суд Москвы — нужна ссылка на дело с сайта mos-gorsud.ru' };
  }
  if (k === 'kad') {
    if (h === 'kad.arbitr.ru' || h === 'arbitr.ru' || h === 'www.arbitr.ru' || h === 'my.arbitr.ru') return { err: 'по ссылке КАД суд не определить — нужен адрес сайта арбитражного суда (например, https://<суд>.arbitr.ru)' };
    return { page: 'https://' + h + '/' };
  }
  if (k === 'pskov' || k === 'msport') return { err: 'мировые судьи: контакты участка коллектор не читает — впишите их в карточку суда вручную' };
  return { err: 'сайт не распознан как сайт суда (sudrf.ru, mos-gorsud.ru, arbitr.ru)' };
}
// строки страницы: переносы — по блокам и ячейкам, теги сняты
function ciLines(html) {
  return decodeEntities(String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<a\b[^>]*href\s*=\s*["']mailto:([^"'?]+)[^"']*["'][^>]*>/gi, ' $1 ')
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d|table|dd|dt|section|header|footer)>/gi, '\n').replace(/<\/t[dh]>/gi, ' \t ')
    .replace(/<[^>]+>/g, ' '))
    .split('\n').map(x => x.replace(/\s*\t\s*/g, ' ').replace(/[  ]+/g, ' ').trim()).filter(Boolean);
}
const RE_CI_MAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const RE_CI_PHONE = /(?:\+7|8)?[\s-]*\(\d{3,5}\)[\s-]*\d{1,3}(?:[\s-]?\d{2}){1,2}|(?:\+7|8)[\s-]*\d{3,5}[\s-]+\d{1,3}(?:[\s-]?\d{2}){1,2}/g;
const ciVal = l => l.replace(/^[^:]{1,60}:\s*/, '').trim();
function parseCourtInfo(html) {
  const lines = ciLines(html), out = { name: '', address: '', phones: [], emails: [], hours: '' };
  const t = (String(html || '').match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || String(html || '').match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1];
  if (t) out.name = decodeEntities(t.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 200);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], lab = (l.match(/^([^:]{1,60}):/) || [])[1] || '';
    if (!out.address && /адрес/i.test(lab) && !/почт|e-?mail|сайт|интернет|web/i.test(lab)) { const v = ciVal(l) || lines[i + 1] || ''; if (/\d{6}|ул\.|пр-?т|просп|пл\.|д\.\s*\d/i.test(v)) out.address = v.slice(0, 250); }
    if (!out.hours && /(режим|график|часы|время)\s+работы/i.test(l)) { const v = ciVal(l); out.hours = (v && !/работы\s*$/i.test(v) ? v : (lines[i + 1] || '')).slice(0, 250); }
    if (/телефон|тел\.|факс|справочн|при[её]мн|канцеляри|экспедиц/i.test(l)) {
      for (const m of l.matchAll(RE_CI_PHONE)) {
        const num = m[0].replace(/\s+/g, ' ').trim(), digits = num.replace(/\D/g, '');
        if (digits.length < 10 || digits.length > 11 || out.phones.some(p => p.num.replace(/\D/g, '') === digits)) continue;
        const before = l.slice(0, m.index).replace(/[\s:,;–—-]+$/, '').split(/[;,]/).pop().replace(/^[\s:–—-]+/, '').trim();
        out.phones.push({ label: before.slice(-60) || 'телефон', num });
        if (out.phones.length >= 8) break;
      }
    }
    for (const m of l.matchAll(RE_CI_MAIL)) { const e = m[0].toLowerCase(); if (!out.emails.includes(e) && out.emails.length < 4) out.emails.push(e); }
  }
  if (!out.address) { const a = lines.find(x => /\b\d{6},\s*\S/.test(x) && /(г\.|город|ул\.|улица|просп|пр-?т|пл\.)/i.test(x)); if (a) out.address = (a.match(/\d{6},[\s\S]*$/) || [a])[0].slice(0, 250); }
  return out;
}
async function courtInfo(body, context) {
  const src = String((body && (body.url || body.site)) || '').trim(), pi = courtInfoPage(src);
  if (pi.err) return { ok: false, error: pi.err, ver: COLLECTOR_VER };
  const key = CI_KEY(pi.page); let iam = null;
  // кэш — только при доступном бакете; сбой бакета чтению страницы не мешает
  if (ENV.BUCKET) { try { iam = await iamToken(context); } catch (e) { iam = null; } }
  if (iam && !(body && body.fresh)) {
    try { const raw = await s3get(key, iam); const j = raw ? jsonOf(raw) : null; if (j && j.info && Date.now() - Date.parse(j.info.at) < CI_TTL_MS) return Object.assign(j, { cached: true, ver: COLLECTOR_VER }); } catch (e) { /* ниже — чтение страницы */ }
  }
  let r; try { r = await fetchPageRetry(pi.page, Number(ENV.TIMEOUT_MS) || 25000, () => {}, 3000); } catch (e) { return { ok: false, error: 'сайт суда не ответил: ' + errText(e), page: pi.page, ver: COLLECTOR_VER }; }
  if (!r || r.status >= 400 || pageBlocked(r.text)) return { ok: false, error: r && pageBlocked(r.text) ? 'сайт суда не пустил (похоже на капчу или блокировку)' : 'сайт суда не отдал страницу (HTTP ' + (r ? r.status : '—') + ')', page: pi.page, ver: COLLECTOR_VER };
  const p = parseCourtInfo(r.text);
  if (!p.address && !p.phones.length && !p.emails.length) return { ok: false, error: 'на странице суда не найдено ни адреса, ни телефона, ни e-mail — получено ' + pageBrief(r), page: pi.page, ver: COLLECTOR_VER };
  const info = Object.assign(p, { site: new URL(pi.page).origin, page: pi.page, at: new Date().toISOString() });
  const res = { ok: true, info };
  if (iam) { try { await s3put(key, JSON.stringify(res), iam); } catch (e) { /* кэш не записан — ответ всё равно отдаётся */ } }
  return Object.assign({}, res, { cached: false, ver: COLLECTOR_VER });
}
// v3.34 (O-276): реквизиты госпошлины со страницы «Государственная пошлина» суда общей юрисдикции.
// v3.55 (O-498): арбитражные суды — страница «Образец заполнения квитанции» (у пяти судов реквизиты лежат в другом месте, сверено 28.12.2026),
// суды Москвы — «Реквизиты для оплаты государственной пошлины», мировые судьи — порталы Санкт-Петербурга и Псковской области. Прочее — причина в ответе.
const CF_ARB = { spb: '/node/13333', irkutsk: '/gosposhlina/rekvizity', perm: '/materials/377540', tver: '/requisites_duty', fasszo: '/rekvizity' };
const CF_KEY = h => 'collector/courtfee/' + crypto.createHash('sha256').update(h, 'utf8').digest('hex').slice(0, 32) + '.json';
function courtFeePage(url) {
  let u = null; try { u = new URL(String(url || '').trim()); } catch (e) { return { err: 'некорректная ссылка' }; }
  if (!/^https?:$/.test(u.protocol) || netHostBad(u.hostname)) return { err: 'адрес не похож на сайт суда' };
  const h = u.hostname.toLowerCase().replace(/\.$/, ''), k = hostKind(u.href);
  if (hostIn(h, 'msudrf.ru')) return msHost(h) ? { page: 'https://' + h + MS_FEE } : { err: 'это общий сайт мировых судей, а не сайт участка' };
  if (hostIn(h, 'mos-sud.ru')) return { err: 'портал мировых судей Москвы реквизиты коллектору не отдаёт — возьмите ОКТМО на сайте участка' };
  if (k === 'sudrf' && /^([a-z0-9-]+\.)+sudrf\.ru$/.test(h) && h !== 'www.sudrf.ru') return { page: 'https://' + h + '/modules.php?name=govduty' };
  if (k === 'mos') {
    const p = u.pathname.toLowerCase().split('/').filter(Boolean), own = p[0] === 'mgs' ? 'mgs' : p[0] === 'rs' && Object.prototype.hasOwnProperty.call(MOS_COURTS, p[1]) ? 'rs/' + p[1] : '';
    return own ? { page: 'https://mos-gorsud.ru/' + own + '/services/gosudarstvennaya-poshlina' } : { err: 'по ссылке не видно, какой это суд Москвы' };
  }
  if (k === 'kad') {
    const m = /^([a-z0-9-]+)\.arbitr\.ru$/.exec(h);
    if (!m || /^(www|kad|my|ras|rad|recess|guard|m|api)$/.test(m[1])) return { err: 'это общий сайт арбитражных судов, а не сайт суда' };
    return { page: 'https://' + h + (Object.prototype.hasOwnProperty.call(CF_ARB, m[1]) ? CF_ARB[m[1]] : '/process/duty/invoice') };
  }
  const no = h === 'mirsud.spb.ru' ? /^\/court-sites\/(\d{1,3})\/?$/.exec(u.pathname) : h === 'mirsud.pskov.ru' && /^\/courtsst\/?$/.test(u.pathname) ? /^(\d{1,3})$/.exec(u.searchParams.get('id') || '') : null;
  if (no) return { page: h === 'mirsud.spb.ru' ? 'https://mirsud.spb.ru/court-sites/' + no[1] : 'http://mirsud.pskov.ru/courtsst/?id=' + no[1] };
  return { err: 'сайт не распознан как сайт суда' };
}
// v3.55: КБК пошлины из строки, где их несколько и цифры разделены пробелами; первым — платёж при обращении в суд (…1050110)
function cfKbk(t) { const l = (String(t || '').match(/1\s*8\s*2\s*1\s*0\s*8\s*0\s*[13](?:\s*\d){12}(?!\d)/g) || []).map(x => x.replace(/\s/g, '')); return l.find(x => /1050110$/.test(x)) || l[0] || ''; }
// v3.55: на сайтах судов казначейский и единый счета бывают переставлены местами — различаются по началу номера
const cfAcc = f => (/^40102/.test(f.acc) && /^03/.test(f.corr) ? Object.assign(f, { acc: f.corr, corr: f.acc }) : f);
// v3.55: квитанция арбитражного суда: реквизиты — свойства тега <invoice>, код в okato — это ОКТМО
function parseInvoiceFee(html) {
  const tag = (/<invoice\s([^>]*)>/i.exec(String(html || '')) || [])[1]; if (!tag) return null;
  const at = k => decodeEntities((new RegExp('(?:^|\\s)' + k + '\\s*=\\s*"([^"]*)"', 'i').exec(tag) || [])[1] || '').trim(), num = (k, n) => { const d = at(k).replace(/\s/g, ''); return new RegExp('^\\d{' + n + '}$').test(d) ? d : ''; };
  return cfAcc({ payee: at('recipient').slice(0, 200), inn: num('inn', 10), kpp: num('kpp', 9), oktmo: ((/^(\d\d\s?\d{3}\s?\d{3}(?:\s?\d{3})?)(?!\d)/.exec(at('okato')) || [])[1] || '').replace(/\s/g, ''), kbk: cfKbk(at('kbk')), corr: num('treasury', 20), acc: num('account', 20), bank: at('bank').slice(0, 200), bik: num('bik', 9) });
}
// v3.55: реквизиты обычным текстом (Москва, порталы мировых судей, пять арбитражных судов). Разные ОКТМО на странице — не гадать, поле пустое
function parseTextFee(html) {
  const t = ciLines(html).join(' '), one = (re) => { const l = [...new Set([...t.matchAll(re)].map(m => m[1]))]; return l.length === 1 ? l[0] : ''; };
  return { payee: '', bank: '', oktmo: one(/ОКТМО[^0-9]{0,60}?(\d{8}(?:\d{3})?)(?!\d)/gi), inn: one(/ИНН[^0-9]{0,30}?(\d{10})(?!\d)/gi), kpp: one(/КПП[^0-9]{0,30}?(\d{9})(?!\d)/gi), bik: one(/БИК[^0-9]{0,30}?(\d{9})(?!\d)/gi), kbk: cfKbk(t), acc: one(/(?<!\d)(03\d{18})(?!\d)/g), corr: one(/(?<!\d)(40102\d{15})(?!\d)/g) };
}
// подпись и значение стоят в соседних ячейках; значение проверяется по числу цифр — иначе поле пустое
function parseCourtFee(html, page) {
  // v3.55: вид страницы — по её адресу; суд sudrf.ru читается прежним разбором
  if (page && !hostIn(hostOf(page), 'sudrf.ru') && !hostIn(hostOf(page), 'msudrf.ru')) return parseInvoiceFee(html) || parseTextFee(html);
  const lines = ciLines(html), at = lines.findIndex(x => /^реквизиты для уплаты госпошлины/i.test(x)), L = at < 0 ? [] : lines.slice(at + 1, at + 40);
  const val = re => { const i = L.findIndex(x => re.test(x)); if (i < 0) return ''; const same = L[i].replace(/^[^:]*:\s*/, '').trim(); return (same && L[i].includes(':') ? same : (L[i + 1] && !/:\s*$/.test(L[i + 1]) ? L[i + 1] : '')).trim().slice(0, 200); };
  const num = (re, lens) => { const d = val(re).replace(/\D/g, ''); return lens.includes(d.length) ? d : ''; };
  return { payee: val(/^получатель платежа/i), inn: num(/^инн/i, [10]), kpp: num(/^кпп/i, [9]), oktmo: num(/^октмо/i, [8, 11]), kbk: num(/\(кбк\)|^кбк/i, [20]),
    corr: num(/^номер счета банка/i, [20]), acc: num(/^номер казначейского сч/i, [20]), bank: val(/^наименование банка/i), bik: num(/^бик/i, [9]) };
}
// перечень страниц для ежемесячного опроса: { адрес: время следующего чтения }
const CF_INDEX_KEY = 'collector/courtfee/index.json', CF_POLL_MS = 28 * 24 * 3600 * 1000, CF_RETRY_MS = 24 * 3600 * 1000, CF_PER_RUN = 5;
const CF_NAMES = { oktmo: 'ОКТМО', kbk: 'КБК', inn: 'ИНН', kpp: 'КПП', acc: 'казначейский счёт', corr: 'единый казначейский счёт', bik: 'БИК' };
// что изменилось: сравниваются только реквизиты, прочитанные оба раза, — пустое поле не считается переменой
function courtFeeDiff(a, b) { return a && b ? Object.keys(CF_NAMES).filter(k => a[k] && b[k] && a[k] !== b[k]).map(k => ({ name: CF_NAMES[k], was: a[k], now: b[k] })) : []; }
async function courtFeeCached(page, iam) { try { const raw = await s3get(CF_KEY(page), iam); const j = raw ? jsonOf(raw) : null; return j && j.fee && Date.parse(j.fee.at) > 0 ? j.fee : null; } catch (e) { return null; } }
// чтение страницы и запись в бакет; не прочитано — прежние реквизиты в бакете остаются и отдаются полем last
async function courtFeeRead(page, iam, prev) {
  const bad = error => Object.assign({ ok: false, error, page, ver: COLLECTOR_VER }, prev ? { last: prev } : {});
  let r; try { r = await fetchPageRetry(page, Number(ENV.TIMEOUT_MS) || 25000, () => {}, 3000); } catch (e) { return bad('сайт суда не ответил: ' + errText(e)); }
  if (!r || r.status >= 400 || pageBlocked(r.text)) return bad(r && pageBlocked(r.text) ? 'сайт суда не пустил (похоже на капчу или блокировку)' : 'сайт суда не отдал страницу (HTTP ' + (r ? r.status : '—') + ')');
  const p = parseCourtFee(r.text, page);
  if (!p.oktmo) return bad('на странице суда нет реквизитов госпошлины — получено ' + pageBrief(r));
  const at = new Date().toISOString(), changed = courtFeeDiff(prev, p), fee = Object.assign(p, { page, at });
  if (changed.length) fee.changed = { at, list: changed }; else if (prev && prev.changed) fee.changed = prev.changed;
  if (iam) { try { await s3put(CF_KEY(page), JSON.stringify({ ok: true, fee }), iam); } catch (e) { /* кэш не записан — ответ всё равно отдаётся */ } }
  return { ok: true, fee, cached: false, changedNow: changed, ver: COLLECTOR_VER };
}
async function courtFee(body, context) {
  const src = String((body && (body.url || body.site)) || '').trim(), pi = courtFeePage(src);
  if (pi.err) return { ok: false, error: pi.err, ver: COLLECTOR_VER };
  let iam = null;
  if (ENV.BUCKET) { try { iam = await iamToken(context); } catch (e) { iam = null; } }
  const prev = iam ? await courtFeeCached(pi.page, iam) : null;
  if (prev && !(body && body.fresh) && Date.now() - Date.parse(prev.at) < CI_TTL_MS) return { ok: true, fee: prev, cached: true, ver: COLLECTOR_VER };
  const res = await courtFeeRead(pi.page, iam, prev);
  // реквизиты этого суда нужны пользователю — страница встаёт в ежемесячный опрос
  if (iam && res.ok) { try { const ix = await courtFeeIndex(iam); ix[pi.page] = Date.now() + CF_POLL_MS; await s3put(CF_INDEX_KEY, JSON.stringify(ix), iam); } catch (e) { console.log('перечень опроса реквизитов не записан: ' + errText(e)); } }
  return res;
}
// нет файла — пустой перечень; сбой чтения бакета — ошибка: иначе пустым перечнем затёрся бы настоящий
async function courtFeeIndex(iam) { const raw = await s3get(CF_INDEX_KEY, iam), j = raw ? jsonOf(raw) : null; return j && typeof j === 'object' && !Array.isArray(j) ? j : {}; }
// ежемесячный опрос: только по таймеру, после сбора дел и в пределах его времени; сбой опроса на сбор не влияет
async function courtFeePoll(context, deadline) {
  const out = { read: 0, failed: 0, changed: [] };
  try {
    if (!ENV.BUCKET) return out;
    const iam = await iamToken(context), ix = await courtFeeIndex(iam), raw = await s3get(LINKS_KEY, iam), pack = raw ? sanitizeLinksPack(jsonOf(raw)) : null;
    for (const c of (pack ? pack.cases : [])) for (const l of c.links) { const pi = courtFeePage(l.url); if (!pi.err && !(pi.page in ix)) ix[pi.page] = 0; }
    const due = Object.keys(ix).filter(p => !(Number(ix[p]) > Date.now())).filter(p => { const pi = courtFeePage(p); return !pi.err && pi.page === p; }).sort((a, b) => (Number(ix[a]) || 0) - (Number(ix[b]) || 0)).slice(0, CF_PER_RUN);
    for (const page of due) {
      if (Date.now() > deadline) break;
      const r = await courtFeeRead(page, iam, await courtFeeCached(page, iam));
      ix[page] = Date.now() + (r.ok ? CF_POLL_MS : CF_RETRY_MS);
      if (r.ok) { out.read++; if (r.changedNow.length) out.changed.push({ page, list: r.changedNow }); } else { out.failed++; console.log('реквизиты госпошлины: ' + page + ' — ' + r.error); }
    }
    if (due.length) await s3put(CF_INDEX_KEY, JSON.stringify(ix), iam);
    if (out.read || out.failed) console.log(`Реквизиты госпошлины: прочитано ${out.read}, не прочитано ${out.failed}, изменилось ${out.changed.length}`);
    if (out.changed.length && ENV.TG_TOKEN && ENV.TG_CHAT) await tgSend('Изменились реквизиты госпошлины на сайте суда:\n' + out.changed.map(x => '• ' + new URL(x.page).hostname + ': ' + x.list.map(y => `${y.name} ${y.was} → ${y.now}`).join('; ')).join('\n'));
  } catch (e) { console.log('опрос реквизитов госпошлины не выполнен: ' + errText(e)); }
  return out;
}
// v3.40 (O-319, п. 4): ЕГРЮЛ / ЕГРИП — открытый сервис ФНС. Наружу уходит только ИНН; ответ отдаётся программе и нигде не сохраняется.
// Порядок запросов — как у страницы сервиса: поиск → ожидание → строка с ключом → заказ выписки → ожидание → файл. Поле captchaRequired относится
// к следующему запросу; отказ с кодом — в ERRORS.captchaSearch / captchaVyp: код с картинки не обходится, программа предлагает открыть сайт.
const EG_BASE = 'https://egrul.nalog.ru/', EG_PDF_MAX = 2500000, EG_TURN_MS = Math.min(3000, Number(ENV.EG_TURN_MS) || 1000);
const EG_CAPTCHA = 'ФНС просит ввести код с картинки — повторите позже или откройте сайт ФНС';
// контрольные числа ИНН (10 цифр — организация, 12 — ИП)
function innCheck(v) {
  const s = String(v || ''); if (!/^(\d{10}|\d{12})$/.test(s) || /^0+$/.test(s)) return false;
  const n = k => k.reduce((a, x, i) => a + x * Number(s[i]), 0) % 11 % 10, A = [2, 4, 10, 3, 5, 9, 4, 6, 8], B = [7, 2, 4, 10, 3, 5, 9, 4, 6, 8], C = [3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8];
  return s.length === 10 ? n(A) === Number(s[9]) : n(B) === Number(s[10]) && n(C) === Number(s[11]);
}
async function egGet(path, left, opt) {
  const ms = Math.min(20000, left()); if (ms < 500) throw new Error('сервис ФНС не успел ответить');
  const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(EG_BASE + path, { ...(opt || {}), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; collector)', Accept: 'application/json, */*', 'X-Requested-With': 'XMLHttpRequest', Referer: EG_BASE + 'index.html', ...((opt || {}).headers || {}) }, signal: ctrl.signal });
    return { status: r.status, ok: r.ok, type: r.headers.get('content-type') || '', buf: Buffer.from(await r.arrayBuffer()) };
  } catch (e) { throw ctrl.signal.aborted ? new Error('сервис ФНС не ответил вовремя') : new Error('нет связи с сервисом ФНС: ' + errText(e)); }
  finally { clearTimeout(timer); }
}
const egErr = j => j && j.ERRORS ? (j.ERRORS.captchaSearch || j.ERRORS.captchaVyp ? EG_CAPTCHA : 'ФНС: ' + String([].concat(...Object.values(j.ERRORS))[0] || 'запрос не принят').slice(0, 160)) : '';
async function egJson(path, left, opt) {
  const r = await egGet(path, left, opt), j = jsonOf(r.buf.toString('utf8')), bad = egErr(j); if (bad) throw new Error(bad);
  if (!r.ok || !j) throw new Error('сервис ФНС ответил не так, как ожидалось (HTTP ' + r.status + ')'); return j;
}
const egDate = v => { const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(String(v || '').trim()); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
const egTxt = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n || 300);
// строка ответа → запись; end — дата прекращения деятельности, void — дата признания регистрации недействительной
function egRow(r) {
  return { type: r.k === 'fl' ? 'ip' : 'org', name: egTxt(r.n), short: egTxt(r.c), inn: egTxt(r.i, 12), ogrn: egTxt(r.o, 15), kpp: egTxt(r.p, 9), reg: egDate(r.r), end: egDate(r.e), void: egDate(r.v), head: egTxt(r.g), region: egTxt(r.rn, 120) };
}
// raw — для разбора внутри коллектора (links): файл через облако не проходит, предел больше
async function egrul(body, raw) {
  const inn = String((body && body.inn) || '').replace(/\D/g, ''), till = Date.now() + 45000, left = () => till - Date.now(), bad = error => ({ ok: false, error, ver: COLLECTOR_VER });
  if (!innCheck(inn)) return bad('ИНН указан с ошибкой: 10 цифр у организации, 12 — у ИП');
  let rows;
  try {
    const q = await egJson('', left, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' }, body: new URLSearchParams({ vyp3CaptchaToken: '', page: '', query: inn, region: '', PreventChromeAutocomplete: '' }).toString() });
    if (!q.t) throw new Error('сервис ФНС не принял запрос');
    let j; do { await sleep(EG_TURN_MS); j = await egJson('search-result/' + encodeURIComponent(q.t) + '?r=' + Date.now(), left); } while (j.status === 'wait');
    if (!Array.isArray(j.rows) || /err|fail/i.test(String(j.status || ''))) throw new Error('сервис ФНС ответил не так, как ожидалось'); rows = j.rows;
  } catch (e) { return bad(errText(e)); }
  // дата прекращения в незнакомом виде или записи не о том, кого спрашивали, — «не разобрано», а не «действует» и не «не найдено»
  const odd = v => !!String(v == null ? '' : v).trim() && !egDate(v);
  // ответ — о том, кого спрашивали; у одного ИНН записей может быть несколько (ИП регистрировался заново) — первой действующая, затем новая
  const on = r => !egDate(r.e) && !egDate(r.v), mine = rows.filter(r => r && String(r.i || '') === inn && r.k === (inn.length === 12 ? 'fl' : 'ul')).sort((a, b) => on(b) - on(a) || egDate(b.r).localeCompare(egDate(a.r)));
  if ((rows.length && !mine.length) || mine.some(r => odd(r.e) || odd(r.v))) return bad('ответ ФНС не разобран — откройте сайт ФНС');
  const at = new Date().toISOString(); if (!mine.length) return { ok: true, found: 0, rec: null, at, ver: COLLECTOR_VER };
  const out = { ok: true, found: mine.length, rec: egRow(mine[0]), at, ver: COLLECTOR_VER }; if (!body.pdf) return out;
  // сведения уже есть: сбой выписки их не отменяет
  try {
    const t = encodeURIComponent(mine[0].t || ''); if (!t) throw new Error('ФНС не дала ссылку на выписку'); await egJson('vyp-request/' + t + '?r=', left);
    let st; do { await sleep(EG_TURN_MS); st = await egJson('vyp-status/' + t + '?r=' + Date.now(), left); } while (st.status === 'wait');
    if (st.status !== 'ready') throw new Error('ФНС не подготовила выписку — повторите запрос');
    const f = await egGet('vyp-download/' + t, left); if (!f.ok || f.buf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('ФНС не отдала файл выписки (HTTP ' + f.status + ')');
    if (raw) { if (f.buf.length > LK_PDF_MAX) throw new Error('выписка слишком большая'); out.buf = f.buf; return out; }
    if (f.buf.length > EG_PDF_MAX) throw new Error('выписка больше 2,5 МБ и через облако не проходит — возьмите её на сайте ФНС');
    out.pdf = f.buf.toString('base64');
  } catch (e) { out.pdfError = errText(e); }
  return out;
}
// v3.64 (O-516): поиск по названию. Программа не решает, кто из найденных нужен: отдаётся список, выбирает человек. more — ФНС нашла больше, чем показано
async function egrName(body) {
  const name = egTxt(body && body.name, 200), region = /^\d{2}$/.test(String((body && body.region) || '')) ? String(body.region) : '', till = Date.now() + 35000, left = () => till - Date.now(), bad = error => ({ ok: false, error, ver: COLLECTOR_VER });
  if (name.replace(/[^а-яёa-z0-9]/gi, '').length < 3) return bad('название слишком короткое');
  try {
    const q = await egJson('', left, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' }, body: new URLSearchParams({ vyp3CaptchaToken: '', page: '', query: name, region, PreventChromeAutocomplete: '' }).toString() });
    if (!q.t) throw new Error('сервис ФНС не принял запрос');
    let j; do { await sleep(EG_TURN_MS); j = await egJson('search-result/' + encodeURIComponent(q.t) + '?r=' + Date.now(), left); } while (j.status === 'wait');
    if (!Array.isArray(j.rows) || /err|fail/i.test(String(j.status || ''))) throw new Error('сервис ФНС ответил не так, как ожидалось');
    const list = j.rows.filter(r => r && innCheck(r.i)).map(egRow);
    // дата прекращения в незнакомом виде — фирму нельзя показать действующей
    j.rows.filter(r => r && innCheck(r.i)).forEach((r, i) => { if ((r.e && !list[i].end) || (r.v && !list[i].void)) list[i].odd = true; });
    return { ok: true, list: list.filter(x => !x.odd), more: Number((j.rows[0] || {}).tot) > j.rows.length || list.length < j.rows.length || list.some(x => x.odd), region, at: new Date().toISOString(), ver: COLLECTOR_VER };
  } catch (e) { return bad(errText(e)); }
}
// v3.60 (O-502): связи компании. Наружу уходит только ИНН, по запросу программы; ответ нигде не сохраняется.
// Руководители и участники — из выписки ЕГРЮЛ (у части организаций доступ к ним ограничен); «кто где руководит и участвует» — сервис ФНС
// «Прозрачный бизнес» (pb.nalog.ru, «Участие в ЮЛ») по ИНН человека или организации. По фамилии не ищется: люди сопоставляются только по ИНН.
// Каждая часть отвечает за себя: state ok — прочитано целиком, part — показано не всё, hidden — доступ ограничен, none — в выписке раздела нет,
// unread — не прочитано (error — почему). Сбой никогда не выглядит как «связей нет». Код с картинки не обходится.
const LK_PDF_MAX = 15000000, PB_BASE = 'https://pb.nalog.ru/', PB_PAGES = 3, PB_CAPTCHA = 'ФНС просит ввести код с картинки — повторите позже или откройте pb.nalog.ru';
// ── текст выписки ФНС: PDF 1.4 без сжатых объектов, у каждого шрифта таблица ToUnicode ──
function lkPdf(b) {
  const s = b.toString('latin1'), objs = new Map();
  for (const m of s.matchAll(/(?:^|[\r\n])(\d+) 0 obj\b/g)) { const a = m.index + m[0].length; objs.set(m[1], [a, s.indexOf('endobj', a)]); }
  const dict = id => { const o = objs.get(id); if (!o) return ''; const t = s.slice(o[0], o[1]), k = t.search(/stream\r?\n/); return k < 0 ? t : t.slice(0, k); };
  const body = id => { const o = objs.get(id), m = o && /stream\r?\n/.exec(s.slice(o[0], o[1])); if (!m) return ''; try { return zlib.inflateSync(b.subarray(o[0] + m.index + m[0].length), { finishFlush: zlib.constants.Z_SYNC_FLUSH, maxOutputLength: 8000000 }).toString('latin1'); } catch (e) { return ''; } };
  const maps = new Map(), cmap = id => {
    if (maps.has(id)) return maps.get(id); const c = new Map(), d = dict(id), t = body((d.match(/\/ToUnicode (\d+) 0 R/) || [])[1]); c.bold = /Bold/i.test(d);
    for (const m of t.matchAll(/<([0-9a-f]{4})><([0-9a-f]{4})><([0-9a-f]{4})>/gi)) for (let i = parseInt(m[1], 16), e = parseInt(m[2], 16), u = parseInt(m[3], 16); i <= e; i++, u++) c.set(i, String.fromCharCode(u));
    maps.set(id, c); return c;
  };
  const ESC = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }, str = (t, c) => { const v = t.replace(/\\([0-7]{1,3}|\r\n|[\s\S])/g, (m, x) => /^[0-7]/.test(x) ? String.fromCharCode(parseInt(x, 8)) : ESC[x] !== undefined ? ESC[x] : /^[\r\n]/.test(x) ? '' : x); let o = ''; for (let i = 0; i + 1 < v.length; i += 2) o += c.get(v.charCodeAt(i) << 8 | v.charCodeAt(i + 1)) || '\ufffd'; return o; };
  const out = [], seen = new Set(), walk = id => { if (!id || seen.has(id)) return []; seen.add(id); const d = dict(id), k = d.match(/\/Kids\s*\[([^\]]*)\]/); return k ? [...k[1].matchAll(/(\d+) 0 R/g)].flatMap(x => walk(x[1])) : [id]; };
  for (const id of walk((dict((s.match(/\/Root (\d+) 0 R/) || [])[1]).match(/\/Pages (\d+) 0 R/) || [])[1])) {
    const d = dict(id), fonts = {}; for (const m of ((d.match(/\/Font\s*<<([^>]*)>>/) || [])[1] || '').matchAll(/\/(\w+) (\d+) 0 R/g)) fonts[m[1]] = cmap(m[2]);
    const c = [...((d.match(/\/Contents\s*(\[[^\]]*\]|\d+ 0 R)/) || [])[1] || '').matchAll(/(\d+) 0 R/g)].map(x => body(x[1])).join('\n'); let f = null, x = 0, y = 0;
    for (const m of c.matchAll(/[\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+ ([\d.-]+) ([\d.-]+) Tm|\/(\w+) [\d.]+ Tf|\(((?:\\[\s\S]|[^\\()])*)\)\s*Tj/g)) {
      if (m[1] !== undefined) { x = +m[1]; y = +m[2]; } else if (m[3]) f = fonts[m[3]] || null; else if (f && y > 45) { const v = str(m[4], f).replace(/\s+/g, ' ').trim(); if (v) out.push({ x, y, t: v, b: f.bold }); }
    }
  }
  return out;
}
// таблица выписки: разделы → строки { k: подпись, v: значение }; n — номер участника внутри раздела, hid — «Доступ к сведениям ограничен»
function lkSections(items) {
  const out = []; let sec = null, row = null, part = null, head = false;
  const open = t => { sec = { t, parts: [] }; part = null; row = null; out.push(sec); }, need = () => { if (!part) { part = { n: 0, hid: false, rows: [] }; sec.parts.push(part); } return part; };
  for (const i of items) {
    // номер участника набран тем же жирным, что заголовок раздела
    if (i.b) { const num = /^\d{1,4}$/.test(i.t); if (head && !num) { sec.t += ' ' + i.t; continue; } head = false; if (num && sec) { part = { n: Number(i.t), hid: false, rows: [] }; sec.parts.push(part); row = null; continue; } open(i.t); head = true; continue; }
    head = false; if (!sec) continue;
    if (/Доступ к сведениям ограничен/i.test(i.t)) { need().hid = true; row = null; continue; }
    if (i.x < 92 && /^\d{1,5}$/.test(i.t)) { row = { k: '', v: '' }; need().rows.push(row); continue; }
    if (!row) continue; if (i.x >= 300) row.v += (row.v ? ' ' : '') + i.t; else row.k += (row.k ? ' ' : '') + i.t;
  }
  return out;
}
const lkVal = (p, re) => egTxt((p.rows.find(r => re.test(r.k)) || {}).v);
function lkPart(p) {
  const fio = lkVal(p, /^Фамилия/i), name = fio || lkVal(p, /наименование/i), inn = lkVal(p, /^ИНН/i).replace(/\D/g, '').slice(0, 12), share = lkVal(p, /размер доли/i);
  return { type: fio ? 'person' : 'org', name, inn: innCheck(inn) ? inn : '', ogrn: lkVal(p, /^ОГРН/i).replace(/\D/g, '').slice(0, 15), post: lkVal(p, /^Должность/i), share: /^\d+([.,]\d+)?$/.test(share) ? share.replace('.', ',') : '', bad: p.rows.some(r => /недостовер/i.test(r.k + ' ' + r.v)) };
}
function lkTable(sections, re) {
  const parts = sections.filter(x => re.test(x.t)).flatMap(x => x.parts); if (!parts.length) return { state: 'none', list: [] };
  const list = parts.filter(p => !p.hid).map(lkPart), hidden = parts.length - list.length, odd = list.filter(x => !x.name).length;
  return { state: hidden === parts.length ? 'hidden' : hidden || odd ? 'part' : 'ok', hidden, odd, list: list.filter(x => x.name) };
}
// 30.12.2026, живая проба: без пауз сервис после десятка запросов просит код; с паузой 1,2–1,5 с — не просил. Запросы идут по одному
const PB_GAP_MS = Math.min(3000, Number(ENV.PB_GAP_MS) || 1500); let pbLast = 0;
async function pbPost(o, left) {
  const gap = pbLast + PB_GAP_MS - Date.now(); if (gap > 0) await sleep(gap); pbLast = Date.now();
  const ms = Math.min(20000, left()); if (ms < 500) throw new Error('сервис ФНС не успел ответить');
  const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(PB_BASE + 'search-proc.json', { method: 'POST', signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; collector)', 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest', Referer: PB_BASE + 'search.html' }, body: new URLSearchParams(o).toString() });
    const j = jsonOf(await r.text());
    if (j && (j.captchaRequired === true || (j.ERRORS && Object.keys(j.ERRORS).some(k => /captcha/i.test(k))))) throw new Error(PB_CAPTCHA);
    if (j && j.ERRORS) throw new Error('ФНС: ' + String([].concat(...Object.values(j.ERRORS))[0] || 'запрос не принят').slice(0, 160));
    if (!r.ok || !j) throw new Error('сервис ФНС ответил не так, как ожидалось (HTTP ' + r.status + ')'); return j;
  } catch (e) { throw ctrl.signal.aborted ? new Error('сервис ФНС не ответил вовремя') : e instanceof TypeError ? new Error('нет связи с сервисом ФНС: ' + errText(e)) : e; }
  finally { clearTimeout(timer); }
}
// ответ готовится не сразу: пока нужной таблицы нет, это «ещё не готово», а не пустой список
async function pbFind(o, keys, left) {
  const q = await pbPost({ page: '1', pageSize: '100', pbCaptchaToken: '', token: '', ...o }, left); if (!q.id) throw new Error('сервис ФНС не принял запрос');
  for (let i = 0; i < 8; i++) { const b = await pbPost({ id: q.id, method: 'get-response' }, left); if (keys.every(k => b[k] && Array.isArray(b[k].data))) return b; }
  throw new Error('сервис ФНС не подготовил ответ — повторите позже');
}
const pbFirm = x => ({ name: egTxt(x.namec) || egTxt(x.namep), full: egTxt(x.namep), inn: egTxt(x.inn, 12), ogrn: egTxt(x.ogrn, 15), reg: egDate(x.dtreg), region: egTxt(x.regionname, 120), st: String(x.sulst_ex || '') === '10' && String(x.pr_liq || '0') === '0' ? '' : egTxt(x.sulst_name_ex, 160) || (String(x.pr_liq || '0') !== '0' ? 'ликвидация' : 'состояние не указано'), bad: String(x.invalid || '0') !== '0' });
// фирмы, где этот ИНН — руководитель (upr) или участник (uchr). total — сколько фирм насчитала сама ФНС: меньше прочитано — «показано не всё»
async function pbRole(inn, found, k, left) {
  try {
    const t = found[k], own = t.data.filter(x => String(x.inn || '') === inn); if (t.data.length && !own.length) throw new Error('ответ ФНС не о том ИНН');
    const by = new Map(); let total = 0, more = false;
    for (const x of own.slice(0, 5)) {
      // v3.61: ФНС не прислала число фирм — это «не прочитано», а не «фирм нет»
      if (!/^\d+$/.test(String(x.ul_cnt == null ? '' : x.ul_cnt))) throw new Error('ФНС не прислала число фирм');
      total += Number(x.ul_cnt); if (!(Number(x.ul_cnt) > 0)) continue; if (!x.token) throw new Error('ФНС не дала список фирм');
      for (let page = 1; page <= PB_PAGES; page++) {
        const b = await pbFind({ mode: 'search-ul', queryUpr: inn, uprType1: '1', uprType0: '1', queryUl: String(x.name || ''), token: String(x.token), page: String(page) }, ['ul'], left);
        for (const f of b.ul.data) { const v = pbFirm(f); if (v.name || v.inn) by.set(v.ogrn || v.inn || v.name, v); }
        more = !!b.ul.hasMore; if (!more) break;
      }
    }
    const list = [...by.values()]; if (total && !list.length) throw new Error('ФНС насчитала фирм: ' + total + ', но список не отдала');
    return { state: more || own.length > 5 || list.length < total ? 'part' : 'ok', total: Math.max(total, list.length), list };
  } catch (e) { return { state: 'unread', error: errText(e), list: [] }; }
}
async function pbLinks(inn, keys, left) {
  try { const f = await pbFind({ mode: 'search-upr-uchr', queryUpr: inn, uprType1: '1', uprType0: '1' }, keys, left), out = {}; for (const k of keys) out[k] = await pbRole(inn, f, k, left); return out; }
  catch (e) { return Object.fromEntries(keys.map(k => [k, { state: 'unread', error: errText(e), list: [] }])); }
}
async function links(body) {
  const inn = String((body && body.inn) || '').replace(/\D/g, ''), till = Date.now() + 50000, left = () => till - Date.now(), at = new Date().toISOString();
  if (!innCheck(inn)) return { ok: false, error: 'ИНН указан с ошибкой: 10 цифр у организации, 12 — у человека', ver: COLLECTOR_VER };
  if (inn.length === 12) { const p = await pbLinks(inn, ['upr', 'uchr'], left); return { ok: true, kind: 'person', inn, head: p.upr, founder: p.uchr, at, ver: COLLECTOR_VER }; }
  const [e, p] = await Promise.all([egrul({ inn, pdf: true }, true), pbLinks(inn, ['upr', 'uchr'], left)]), out = { ok: true, kind: 'org', inn, rec: e.rec || null, heads: null, founders: null, subs: p.uchr, managed: p.upr, at, ver: COLLECTOR_VER };
  if (e.ok && !e.found) return { ...out, found: 0, heads: { state: 'none', list: [] }, founders: { state: 'none', list: [] } };
  let S = null, err = e.ok ? e.pdfError || '' : e.error; if (e.buf) { try { S = lkSections(lkPdf(e.buf)); } catch (x) { S = null; } if (!S || S.length < 4) { S = null; err = 'выписка не разобрана'; } }
  const no = () => ({ state: 'unread', error: err || 'выписка не получена', list: [] });
  out.heads = S ? lkTable(S, /без доверенности действовать/i) : no(); out.founders = S ? lkTable(S, /Сведения об участниках|об учредителях/i) : no(); return out;
}
// ── v3.45 (O-380): материалы по УИД после решения ──
// Файл состояния: { '<УИД>|<сайт>': { ok, tried, state, err, rows: [{ id, no, date, kind, subj, url, at }] } }. Имён в нём нет.
// ok — время последней удачной проверки: ответили все серверы картотеки и прочитаны карточки новых материалов. Сбой, код с картинки, непонятная
// страница удачной проверкой не считаются. Карточка читается ради предмета и ради сверки УИД: сайт без поля УИД отдал бы чужие материалы.
const MAT_KEY = 'collector/matters.json', MAT_MAX = 200, MAT_PER_RUN = 24, MAT_ROWS = 20, MAT_REPEAT_MS = 3 * 86400000 - 2 * 3600000, MAT_RETRY_MS = 3 * 3600000;
const MAT_PAUSE_MS = Number(ENV.MAT_PAUSE_MS) || 1500, matIso = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '');
const matKey = x => x.uid + '|' + hostOf(x.site);
function cleanMat(list) {
  const out = new Map();
  for (const x of Array.isArray(list) ? list : []) {
    const uid = String((x && x.uid) || '').trim().toUpperCase(), src = String((x && x.site) || ''); if (!US_UID.test(uid) || !/^https:/.test(src) || hostKind(src) !== 'sudrf') continue;
    const m = { number: String(x.number || '').slice(0, 80), uid, site: new URL(src).origin + '/', from: matIso(x.from), till: matIso(x.till) }, k = matKey(m); if (!out.has(k) && out.size < MAT_MAX) out.set(k, m);
  }
  return [...out.values()];
}
// сбой чтения бакета — ошибка, а не «ничего не найдено»: иначе пустым состоянием затёрлось бы прежнее
async function matState(iam) { const raw = await s3get(MAT_KEY, iam), j = raw ? jsonOf(raw) : null; const o = j && j.items && typeof j.items === 'object' && !Array.isArray(j.items) ? j.items : {}; return Object.fromEntries(Object.entries(o).filter(([, x]) => x && typeof x === 'object' && Array.isArray(x.rows)).map(([k, x]) => [k, { ...x, rows: x.rows.filter(y => y && y.id) }])); }
function matPage(html, url) {
  const rows = [];
  for (const m of String(html || '').matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
    const a = m[0].match(/<a\b[^>]*href\s*=\s*["']([^"']*name_op=case[^"']*)["'][^>]*>([\s\S]*?)<\/a>/i); if (!a) continue;
    let u = ''; try { u = new URL(decodeEntities(a[1]), url).href; } catch (e) { continue; }
    const id = (u.match(/[?&]case_id=(\d+)/) || [])[1]; if (!id || !sameCourtSite(u, url) || rows.some(x => x.id === id)) continue;
    const d = stripTags(m[0].slice(m[0].indexOf(a[0]) + a[0].length)).match(RE_DATE); rows.push({ id, no: stripTags(a[2]).replace(/\s+/g, ' ').trim().slice(0, 40), date: d ? egDate(d[1]) : '', url: u });
  }
  return { rows, state: rows.length ? 'found' : CAP_BAD.test(html) ? 'captcha' : /данных по запросу не (обнаружено|найдено)/i.test(stripTags(html)) ? 'none' : /captcha|провер(очн|яющ)\S* (код|числ)|код с картинки/i.test(html) || pageBlocked(html) ? 'captcha' : 'unknown' };
}
function matField(html, name) { const m = String(html || '').match(new RegExp('<td[^>]*>(?:(?!</td>)[\\s\\S])*?' + name + '(?:(?!</td>)[\\s\\S])*</td>\\s*<td[^>]*>([\\s\\S]*?)</td>', 'i')); return m ? stripTags(m[1]).replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) : ''; }
// одно дело: { ...прежнее, tried, state, err, ok?, rows }, fresh — найденное впервые
async function matAsk(it, prev, till) {
  const now = new Date().toISOString(), r = { ok: '', ...(prev || {}), tried: now, state: 'error', err: '', rows: ((prev && prev.rows) || []).slice() }, fresh = [], left = () => till - Date.now();
  const get = async url => {
    for (let i = 0; ; i++) {
      if (left() < 3000) throw new Error('не хватило времени — проверка повторится');
      const p = await fetchPageSmart(url, Math.min(40000, left()));
      if (!courtBusy(p) && p.status !== 429) { if (p.status >= 400) throw new Error('сайт не отдал страницу (HTTP ' + p.status + ')'); return p; }
      if (i >= 2) throw new Error('сайт суда временно не отвечает (перегружен)'); await sleep(Math.min(2500 + i * 2500, Math.max(0, left())));
    }
  };
  try {
    const found = [], ask = async srv => { const url = uidSearchUrl(it.site, 'm', it.uid, srv), p = await get(url), m = matPage(p.text, p.url || url); for (const x of m.rows) if (!found.some(y => y.id === x.id)) found.push(x); return { p, state: m.state }; };
    let a = await ask(1), state = a.state;
    if (SDP_NO.test(a.p.text)) { a = { p: await get(sdpMain(it.site)) }; state = srvsOf(a.p.text).length ? 'none' : 'unknown'; }
    // картотека на нескольких серверах: проверка удачна, только если ответил каждый
    if (state === 'found' || state === 'none') for (const srv of [...new Set([...String(a.p.text).matchAll(/srv_num=(\d)\b/g)].map(m => m[1]))].filter(x => x !== '1' && x !== '0')) { await sleep(MAT_PAUSE_MS); const b = await ask(Number(srv)); if (b.state !== 'found' && b.state !== 'none') { state = b.state; break; } if (b.state === 'found') state = 'found'; }
    if (found.length > MAT_ROWS) { state = 'unknown'; r.err = 'сайт вернул слишком много материалов — похоже, по УИД не отбирает'; }
    else for (const x of found) {
      if (r.rows.some(y => y.id === x.id)) continue;
      // не открылась одна карточка — остальные читаются, но проверка неудачная и повторится
      await sleep(MAT_PAUSE_MS); let p; try { p = await get(x.url); } catch (e) { state = 'error'; r.err = 'карточка материала № ' + x.no + ': ' + errText(e); if (left() < 3000) break; continue; }
      const uids = stripTags(p.text).toUpperCase().match(/\b\d{2}[A-Z]{2}\d{4}-\d{2}-\d{4}-\d{6}-\d{2}\b/g) || [];
      if (!uids.length) { state = 'error'; r.err = 'карточка материала № ' + x.no + ' не прочитана'; continue; } if (!uids.includes(it.uid)) { state = 'unknown'; r.err = 'сайт вернул материал с другим УИД'; continue; }
      const row = { ...x, kind: matField(p.text, 'Вид материала'), subj: matField(p.text, 'Предмет представления'), at: now }; r.rows.push(row); fresh.push(row);
    }
    r.state = state; if (state === 'found' || state === 'none') { r.ok = new Date().toISOString(); r.err = ''; } else if (!r.err) r.err = state === 'captcha' ? 'сайт просит код с картинки' : 'страница не распознана';
  } catch (e) { r.state = 'error'; r.err = errText(e); }
  r.rows = r.rows.slice(-40); return { r, fresh };
}
// пора ли: срок наблюдения идёт или последняя удачная проверка была раньше его конца; удачная — раз в три дня, код с картинки — так же редко
function matDue(it, was, now) {
  const day = mskDay(new Date(now).toISOString()), T = v => Date.parse(v || '') || 0; if (it.till && day > it.till && was && was.ok && mskDay(was.ok) > it.till) return false;
  return now - T(was && was.ok) >= MAT_REPEAT_MS && now - T(was && was.tried) >= (was && was.state === 'captcha' ? MAT_REPEAT_MS : MAT_RETRY_MS);
}
// запись — поверх свежего состояния: проверка кнопкой и таймер могут идти одновременно. После записи — сверка: другой запуск мог записать своё поверх.
// Дело, снятое с наблюдения, хранится ещё 30 дней: перечень, по которому шёл обход, мог устареть
async function matSave(iam, done, keep) {
  for (let i = 0; i < 3; i++) {
    await matPut(iam, done, keep); if (MAT_PAUSE_MS > 100) await sleep(400 + Math.floor(Math.random() * 600)); const st = await matState(iam);
    if (Object.entries(done).every(([k, r]) => st[k] && st[k].tried >= r.tried && r.rows.every(x => st[k].rows.some(y => y.id === x.id)))) return;
  }
}
async function matPut(iam, done, keep) {
  const st = await matState(iam); for (const [k, r] of Object.entries(done)) { const was = (st[k] && st[k].rows) || [], ok = [(st[k] && st[k].ok) || '', r.ok || ''].sort().pop(); st[k] = { ...r, ok, rows: r.rows.concat(was.filter(x => !r.rows.some(y => y.id === x.id))) }; }
  if (keep) for (const k of Object.keys(st)) if (!keep.has(k) && Date.now() - (Date.parse(st[k].tried) || 0) > 30 * 86400000) delete st[k];
  await s3put(MAT_KEY, JSON.stringify({ at: new Date().toISOString(), items: st }), iam);
}
const matLine = (it, x) => `• № ${x.no}${x.date ? ' от ' + x.date.split('-').reverse().join('.') : ''}${x.subj ? ' — ' + x.subj : ''}${it.number ? ' (дело ' + it.number + ')' : ''}`;
async function matWatchRun(context, budgetMs) {
  const out = { checked: 0, failed: 0, fresh: 0 }, till = Date.now() + budgetMs;
  try {
    if (!ENV.BUCKET) return out;
    const iam = await iamToken(context), raw = await s3get(LINKS_KEY, iam), pack = raw ? sanitizeLinksPack(jsonOf(raw)) : null, list = pack ? pack.matWatch : []; if (!list.length) return out;
    const st = await matState(iam), now = Date.now(), at = k => (st[k] && st[k].tried) || '', due = list.filter(x => matDue(x, st[matKey(x)], now)).sort((a, b) => at(matKey(a)).localeCompare(at(matKey(b)))).slice(0, MAT_PER_RUN); if (!due.length) return out;
    // к одному сайту — по одному запросу; разных сайтов — до трёх сразу
    const hosts = new Map(), done = {}, news = []; for (const x of due) { const h = hostOf(x.site); hosts.set(h, (hosts.get(h) || []).concat(x)); } const queue = [...hosts.values()];
    await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => { while (queue.length) for (const x of queue.shift()) {
      if (till - Date.now() < 12000) return; const k = matKey(x), { r, fresh } = await matAsk(x, st[k], till); done[k] = r; if (r.ok >= r.tried) out.checked++; else out.failed++;
      for (const y of fresh) if (!x.from || !y.date || y.date >= x.from) news.push(matLine(x, y)); await sleep(MAT_PAUSE_MS);
    } }));
    if (!Object.keys(done).length) return out; await matSave(iam, done, new Set(list.map(matKey))); out.fresh = news.length;
    console.log(`Материалы по УИД: проверено ${out.checked}, не удалось ${out.failed}, новых ${news.length}`);
    if (news.length && ENV.TG_TOKEN && ENV.TG_CHAT) await tgSend('Новые материалы на сайте суда:\n' + news.slice(0, 15).join('\n') + (news.length > 15 ? `\n… и ещё ${news.length - 15}` : ''));
  } catch (e) { console.log('проверка материалов не выполнена: ' + errText(e)); }
  return out;
}
async function matCheck(body, context) {
  const it = cleanMat([body && body.item])[0]; if (!it) return { ok: false, error: 'УИД или сайт суда не распознан', ver: COLLECTOR_VER };
  const iam = await iamToken(context), k = matKey(it), { r } = await matAsk(it, (await matState(iam))[k], Date.now() + 100000);
  await matSave(iam, { [k]: r }, null); return { ok: true, key: k, item: r, ver: COLLECTOR_VER };
}

// ── v3.67 (O-376): наблюдение за лицом на сайтах судов ──
// Решение пользователя 01.01.2027: имена — «в вашем облаке»: два файла бакета, зашифрованные ключом от кода этой функции. В журнал и Telegram имена не
// попадают. Список присылает программа (personput), найденное забирает она же (personstate); раз в сутки проверяет таймер.
// Запись состояния — «лицо|сайт»: { ok, tried, err, b: { картотека: 1 }, base: { карточка: 1 }, rows: [новое] }. Первое полное чтение картотеки — тихая
// база: новым считается только поступившее с даты начала. Сбой, код с картинки и недочитанный список базу не создают и удачной проверкой не считаются.
const PW_LIST = 'collector/persons.json', PW_STATE = 'collector/persons-state.json', PW_MAX = 5, PW_SITES = 10, PW_Q = 7, PW_KEEP = 100, PW_BACK = 90;
const PW_DAY_MS = 20 * 3600000, PW_RETRY_MS = 2 * 3600000, PW_ROUND_MS = 72 * 3600000, PW_SLOW = 'не хватило времени';
const pwKey = () => crypto.createHash('sha256').update('sanegor-persons|' + String(ENV.SECRET || ''), 'utf8').digest();
function pwSeal(o, file) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', pwKey(), iv); c.setAAD(Buffer.from(file)); const data = Buffer.concat([c.update(JSON.stringify(o), 'utf8'), c.final()]);
  return JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') });
}
function pwOpen(raw, file) {
  const j = JSON.parse(raw), B = x => Buffer.from(String(x || ''), 'base64'), d = crypto.createDecipheriv('aes-256-gcm', pwKey(), B(j.iv), { authTagLength: 16 }); d.setAAD(Buffer.from(file)); d.setAuthTag(B(j.tag));
  return JSON.parse(Buffer.concat([d.update(B(j.data)), d.final()]).toString('utf8'));
}
// сбой бакета — ошибка: иначе пустым затёрлось бы прежнее. Не расшифровалось (сменили код функции) — начинается заново, программа пришлёт список ещё раз
async function pwRead(file, iam) { const raw = await s3get(file, iam); if (!raw) return null; try { return pwOpen(raw, file); } catch (e) { console.log('наблюдение за лицами: файл не расшифрован, начинается новый'); return null; } }
// сайт ищет название целыми словами: «Ромашка» находит, «ООО Ромашка» — нет (проверено 01.01.2027). Форма и кавычки убираются, берётся самая длинная часть
const PW_FORM = /(^|\s)(общество с ограниченной ответственностью|(публичное |непубличное |открытое |закрытое )?акционерное общество|товарищество собственников (жилья|недвижимости)|индивидуальный предприниматель|ООО|ОАО|ЗАО|ПАО|НАО|АО|ИП|ПКО|МКК|МФК|ТСЖ|ТСН|СНТ|ДНТ|ГСК|ЖСК|МУП|ГУП|ФГУП|МБУ|ГБУ|КПК|АНО|НКО)(?=\s|$)/gi;
function pwName(v) {
  const s = String(v || '').replace(/\s+/g, ' ').trim().slice(0, 200), l = s.split(/["«»“”„']+/).map(x => x.replace(PW_FORM, ' ').replace(PW_FORM, ' ').replace(/[^А-Яа-яЁёA-Za-z0-9 .\-]+/g, ' ').replace(/\s+/g, ' ').replace(/^[ .\-]+|[ .\-]+$/g, '')).sort((a, b) => b.length - a.length);
  return (l[0] || '').replace(/[^А-Яа-яЁёA-Za-z]/g, '').length >= 3 ? l[0].slice(0, 80) : '';
}
const pwNorm = s => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^а-яa-z0-9]+/g, ' ').trim();
// имя видно среди сторон. Представителя и третье лицо сайт находит, но в списке не показывает — по одной строке дело не отбрасывается (v3.68)
// pwAlien: ни одной строки с именем, и есть дела старше заданной даты или их больше 500 — сайт запрос не понял и отдал свой архив
const pwAlien = (it, r, back) => r.rows.length > 0 && !r.rows.some(x => pwHas(it, x)) && (r.total > 500 || r.rows.some(x => x.date && x.date < back));
const pwHas = (it, r) => { const w = pwNorm(pwName(it.name)).split(' ')[0]; return !(r.sides || []).length || r.sides.length >= 40 || pwNorm(r.sides.join(' ')).includes(w); };
const pwSiteOk = (site, q) => /^https:/.test(site) && (q === 'mos' ? hostOf(site) === 'mos-gorsud.ru' : pskFind(q) ? hostOf(site) === 'mirsud.pskov.ru' : Object.prototype.hasOwnProperty.call(MC_NAME, q) && hostKind(site) === 'sudrf');
function pwClean(list) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    const id = String((x && x.id) || ''), name = String((x && x.name) || '').replace(/\s+/g, ' ').trim().slice(0, 200); if (!/^[A-Za-zА-Яа-я0-9_-]{1,40}$/.test(id) || !pwName(name) || out.some(y => y.id === id) || out.length >= PW_MAX) continue;
    const sites = []; for (const s of Array.isArray(x.sites) ? x.sites : []) { const site = String((s && s.site) || ''), qs = [...new Set((Array.isArray(s && s.qs) ? s.qs : []).map(String))].filter(q => pwSiteOk(site, q)).slice(0, PW_Q); if (qs.length && sites.length < PW_SITES && !sites.some(y => hostOf(y.site) === hostOf(site))) sites.push({ site: new URL(site).origin + '/', qs }); }
    if (sites.length) out.push({ id, name, sites, from: matIso(x.from) || mskDay(), till: matIso(x.till), off: !!x.off });
  }
  return out;
}
const pwK = (it, s) => it.id + '|' + hostOf(s.site);
const pwOn = (it, day) => !it.off && it.from <= day && (!it.till || day <= it.till);
const pwDue = (e, now) => { const T = v => Date.parse(v || '') || 0; return !e || !!e.cont || (now - T(e.ok) >= PW_DAY_MS && now - T(e.tried) >= (e.cap ? PW_DAY_MS : PW_RETRY_MS)); };
// одно лицо на одном сайте: { запись, новое }
// v3.68 (O-538): todo — картотеки, которые в этом круге ещё не прочитаны (и страница, с которой продолжить), qd — прочитанные и когда; cont — остановились
// только из-за времени, продолжить можно сразу. Удачной проверка становится, когда прочитаны все картотеки; её время — самое раннее из них
async function pwAsk(it, s, prev, till) {
  const now = new Date().toISOString(), e = { ok: '', ...(prev || {}), tried: now, err: '', cap: 0, cont: 0, v: 2, b: { ...((prev && prev.v === 2 && prev.b) || {}) }, base: { ...((prev && prev.base) || {}) }, rows: ((prev && prev.rows) || []).slice() }, fresh = [], back = new Date(Date.parse(it.from + 'T00:00:00Z') - PW_BACK * 86400000).toISOString().slice(0, 10);
  const t0 = Date.now(), key = x => x.q + (x.srv > 1 ? x.srv : ''), old = Object.values((prev && prev.qd) || {}).sort()[0], go = !!(prev && (prev.todo || []).length) && !(old && t0 - Date.parse(old) > PW_ROUND_MS);
  const qd = go ? { ...prev.qd } : {}, todo = go ? prev.todo.filter(x => s.qs.includes(x.q)).map(x => ({ ...x })) : []; for (const q of s.qs) if (!qd[q] && !todo.some(x => key(x) === q)) todo.push({ q, srv: 1, page: 1, vn: '', at: '' });
  e.todo = todo; e.qd = qd; let all = true, moved = false, slow = false, items = todo.slice();
  // портал Москвы дату поступления не показывает: первая проверка позже начала наблюдения — дело с номером этого года показывается, а не пропускается
  const noDate = x => it.from < mskDay() && ((/[\/-](20\d\d)(?!\d)/.exec(String(x.no || '')) || [])[1] || '') >= it.from.slice(0, 4);
  try {
    for (let step = 0; step < 2 && items.length; step++) {
      const a = await myCases({ name: it.name, from: back, items: items.map(x => ({ site: s.site, q: x.q, name: it.name, srv: x.srv, page: x.page, vn: x.vn })) }, { name: pwName, max: PW_Q * 4, ms: Math.max(4000, till - Date.now()) }); if (!a.ok) throw new Error(a.error); const more = [];
      for (const r of a.results) {
        const q = key(r), first = !e.b[q], alien = pwAlien(it, r, back), full = !alien && r.full && (r.state === 'found' || r.state === 'none'), w = todo.find(x => key(x) === q), part = !full && !alien && r.err === PW_SLOW && !r.gap && r.next && r.next.page > r.page;
        if (!full) { all = false; e.err = alien ? 'сайт суда не отобрал дела по имени — поищите на сайте сами' : r.err || 'список прочитан не полностью'; if (r.state === 'captcha') e.cap = 1; if (r.err === PW_SLOW || till - Date.now() < 3500) slow = true; }
        if (full || part || (!first && !alien)) for (const x of r.rows) {
          const k = q + '|' + x.id; if (e.base[k]) continue; if (first && !(x.date ? x.date >= it.from : noDate(x))) { e.base[k] = 1; continue; }
          // больше сотни неразобранных: лишнее не считается известным и не теряется молча
          if (e.rows.length >= PW_KEEP) { all = false; e.err = 'новых дел больше ' + PW_KEEP + ' — показаны не все, уточните имя'; continue; }
          e.base[k] = 1;
          const row = { k, q: r.q, no: x.no, date: x.date, cat: x.cat, sides: x.sides.slice(0, 12), judge: x.judge, res: x.res, court: x.court || '', url: x.url, at: now }; e.rows.push(row); fresh.push(row);
        }
        if (full) { e.b[q] = 1; qd[q] = w.at || now; todo.splice(todo.indexOf(w), 1); moved = true; }
        else if (part) { Object.assign(w, { page: r.next.page, vn: r.next.vn || '', at: w.at || now }); moved = true; }
        // продолжение с середины не прочиталось по другой причине — картотека читается заново с первой страницы
        else if (r.err !== PW_SLOW && !slow) Object.assign(w, { page: 1, vn: '', at: '' });
        if (r.srv <= 1) for (const srv of r.srvs || []) { const n = { q: r.q, srv: Number(srv), page: 1, vn: '', at: '' }; if (!qd[key(n)] && !todo.some(x => key(x) === key(n))) { todo.push(n); more.push(n); } }
      }
      items = more; if (more.length) await sleep(Number(process.env.MC_PAUSE_MS) || 1200);
    }
    if (all && !todo.length) { e.ok = Object.values(qd).sort()[0] || now; e.qd = {}; }
    // сайт отвечает медленно, но чтение продвинулось (или времени изначально было мало) — продолжение с этого места
    else if (slow && !e.cap && todo.length) { const n = Object.keys(qd).length; e.cont = moved || till - t0 < 60000 ? 1 : 0; e.err = `сайт суда отвечает медленно: прочитано картотек ${n} из ${n + todo.length}, остальные — при следующей проверке`; }
  } catch (x) { e.err = errText(x); }
  return { e, fresh };
}
// запись — поверх свежего состояния: таймер и проверка из программы могут идти вместе. Снятые лица и суды из состояния уходят
async function pwSave(iam, done, tg) {
  const st = (await pwRead(PW_STATE, iam)) || {}, list = ((await pwRead(PW_LIST, iam)) || {}).list || [], items = st.items || {};
  for (const [k, e] of Object.entries(done)) { const w = items[k]; items[k] = !w ? e : { ...(w.tried > e.tried ? w : e), ok: [w.ok || '', e.ok || ''].sort().pop(), b: { ...w.b, ...e.b }, base: { ...w.base, ...e.base }, rows: (w.rows || []).concat(e.rows.filter(x => !(w.rows || []).some(y => y.k === x.k))) }; }
  const keep = new Set(list.flatMap(it => it.sites.map(s => pwK(it, s)))); for (const k of Object.keys(items)) if (!keep.has(k)) delete items[k];
  const next = { items, tg: tg ? tg(st.tg || []) : st.tg || [] }; await s3put(PW_STATE, pwSeal(next, PW_STATE), iam); return next;
}
// pick — какие записи брать; say — сообщать ли в Telegram (проверку из программы пользователь видит сам)
async function pwRun(iam, ms, pick, say) {
  const till = Date.now() + ms, out = { checked: 0, failed: 0, fresh: 0, left: 0 }, list = ((await pwRead(PW_LIST, iam)) || {}).list || []; if (!list.length) return out;
  const st = (await pwRead(PW_STATE, iam)) || {}, was = st.items || {}, day = mskDay(), at = k => (was[k] && was[k].tried) || '', due = list.filter(it => pwOn(it, day)).flatMap(it => it.sites.map(s => ({ it, s, k: pwK(it, s) }))).filter(x => pick(x, was[x.k])).sort((a, b) => at(a.k).localeCompare(at(b.k)));
  const hosts = new Map(), done = {}, news = []; for (const x of due) { const h = hostOf(x.s.site).replace(/--/g, '.'); hosts.set(h, (hosts.get(h) || []).concat(x)); } const queue = [...hosts.values()];
  await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => { while (queue.length) for (const x of queue.shift()) {
    if (till - Date.now() < (Number(process.env.PW_MIN_MS) || 20000)) { out.left++; continue; } const { e, fresh } = await pwAsk(x.it, x.s, was[x.k], till); done[x.k] = e; if (e.err) out.failed++; else out.checked++; if (e.cont) out.left++;
    for (const r of fresh) news.push({ no: r.no, host: hostOf(x.s.site) }); await sleep(Number(process.env.MC_PAUSE_MS) || 1200);
  } }));
  out.fresh = news.length; const canSay = say && ENV.TG_TOKEN && ENV.TG_CHAT; let tg = (st.tg || []); if (Object.keys(done).length) tg = (await pwSave(iam, done, old => (canSay ? old.concat(news).slice(-50) : old))).tg;
  // не ушло — останется в очереди до следующего запуска
  if (canSay && tg.length) { const sent = tg.length; await tgSend('Наблюдение на сайтах судов: новых дел ' + sent + '\n' + tg.slice(0, 15).map(x => `• № ${x.no} (${x.host})`).join('\n') + (sent > 15 ? `\n… и ещё ${sent - 15}` : '') + '\nПодробности — в программе: «Суды и мониторинг» → «Наблюдение за лицом»'); await pwSave(iam, {}, old => old.slice(sent)); }
  return out;
}
async function pwTimer(context, ms) {
  try { if (!ENV.BUCKET || ms < (Number(process.env.PW_MIN_MS) || 20000)) return; const now = Date.now(), r = await pwRun(await iamToken(context), ms, (x, e) => pwDue(e, now), true); if (r.checked || r.failed) console.log(`Наблюдение за лицами: проверено ${r.checked}, не удалось ${r.failed}, новых ${r.fresh}, осталось ${r.left}`); }
  catch (e) { console.log('наблюдение за лицами не выполнено: ' + errText(e)); }
}
async function pwState(iam) {
  const l = await pwRead(PW_LIST, iam), st = (await pwRead(PW_STATE, iam)) || {}, items = {};
  for (const [k, e] of Object.entries(st.items || {})) items[k] = { ok: e.ok, tried: e.tried, err: e.err, cap: e.cap ? 1 : 0, known: Object.keys(e.base || {}).length, rows: e.rows || [] };
  return { ok: true, rev: (l && Number(l.rev)) || 0, count: l ? l.list.length : 0, items, ver: COLLECTOR_VER };
}
async function pwAction(body, context) {
  const iam = await iamToken(context);
  if (body.action === 'personput') {
    const rev = Number(body.rev) || 0, was = await pwRead(PW_LIST, iam), ids = v => (Array.isArray(v) ? v : []).map(String).filter(x => /^[A-Za-zА-Яа-я0-9_-]{1,40}$/.test(x));
    // удалённые лица (только коды, без имён) помнятся: список с устройства, которое об удалении ещё не знает, имя не вернёт
    const del = [...new Set(ids(was && was.del).concat(ids(body.del)))].slice(-300), gone = l => l.filter(x => !del.includes(x.id)), list = pwClean(gone(Array.isArray(body.list) ? body.list.filter(x => x && typeof x === 'object').map(x => ({ ...x, id: String(x.id || '') })) : []));
    // другое устройство уже прислало более новый список
    if (was && Number(was.rev) > rev) {
      const left = gone(was.list); if (left.length !== was.list.length) { await s3put(PW_LIST, pwSeal({ rev: Number(was.rev), list: left, del }, PW_LIST), iam); await pwSave(iam, {}, null); }
      return { ok: true, stale: true, rev: Number(was.rev), count: left.length, ver: COLLECTOR_VER };
    }
    await s3put(PW_LIST, pwSeal({ rev, list, del }, PW_LIST), iam); if (was) await pwSave(iam, {}, list.length ? null : () => []); return { ok: true, rev, count: list.length, ver: COLLECTOR_VER };
  }
  if (body.action === 'personcheck') {
    const id = String(body.id || ''), now = Date.now(), r = await pwRun(iam, Math.min(100000, Math.max(5000, fnLeft(context) - 20000)), (x, e) => (id ? x.it.id === id && (!body.since || !e || !!e.cont || (Date.parse(e.tried) || 0) < Number(body.since)) : pwDue(e, now)), false);
    return { ...(await pwState(iam)), run: { ...r, since: Number(body.since) || now } };
  }
  return pwState(iam);
}

// v3.15: проверка доставки на личный сервер. Возвращает только несекретное: адрес сервера, длину кода, были ли пробелы по краям,
// совпадает ли код с кодом программы (программа присылает SHA-256 своего кода в body.hash), и ответ сервера на ping.
async function bridgeCheck(body) {
  const rawUrl = String(ENV.BRIDGE_URL || ''), rawSecret = String(ENV.BRIDGE_SECRET || ''), cfg = fnCfg();
  const out = { ok: true, collectorVer: COLLECTOR_VER, bridgeUrl: cfg.bridge, urlHadSpaces: rawUrl !== cfg.bridge, secretSet: !!cfg.secret, secretLen: cfg.secret.length, secretHadSpaces: rawSecret !== cfg.secret,
    sameAsProgram: body && body.hash ? crypto.createHash('sha256').update(cfg.secret, 'utf8').digest('hex') === String(body.hash).toLowerCase() : null, ping: null };
  if (!cfg.bridge || !cfg.secret) { out.ping = { ok: false, error: 'не заданы BRIDGE_URL / BRIDGE_SECRET в переменных функции' }; return out; }
  try {
    // v3.19: проверка доставки — с пределом ожидания 20 с
    const r = await fetchT(cfg.bridge, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ secret: cfg.secret, action: 'ping' }) }, 20000);
    const j = jsonOf(r.text);
    out.ping = { http: r.status, ok: !!(j && j.ok), error: j && j.error ? String(j.error) : (j ? '' : 'ответ не JSON'), serverVer: j && j.ver ? j.ver : undefined };
  } catch (e) { out.ping = { ok: false, error: 'нет связи: ' + String((e && e.message) || e) }; }
  return out;
}
// v3.16: состояние сбора словами. ok — все ссылки обработаны и события доставлены; partial — доставлено, но часть ссылок
// не обработана (ошибка, блокировка, страница не распознана, ссылка на другое дело) или сбор остановлен по времени;
// error — события не доставлены на личный сервер.
function collectState(stats, sendErr) {
  const miss = [];
  if (stats.failed) miss.push('ошибок: ' + stats.failed);
  if (stats.blocked) miss.push('сайт суда не пустил: ' + stats.blocked);
  if (stats.unparsed) miss.push('страница не распознана: ' + stats.unparsed);
  if (stats.off) miss.push('сайт суда не отвечает, отложено ссылок: ' + stats.off);
  if (stats.linkMismatch) miss.push('ссылка на другое дело: ' + stats.linkMismatch);
  if (stats.partial) miss.push(stats.left ? 'не хватило времени на ссылки: ' + stats.left + ' — следующий запуск начнётся с них' : 'сбор остановлен по времени');
  if (sendErr) return { state: 'error', stateText: 'события собраны, но не доставлены на личный сервер: ' + sendErr + (miss.length ? '; кроме того, ' + miss.join('; ') : '') };
  if (miss.length) return { state: 'partial', stateText: 'сбор частичный — ' + miss.join('; ') };
  return { state: 'ok', stateText: 'сбор полный: все ссылки обработаны, события доставлены' };
}
export async function handler(event, context) {
  try {
    const d = decodeFnEvent(event);
    if (d.kind === 'http' && d.method === 'OPTIONS') return fnResp(204, {});
    if (d.kind === 'http') {
      if (!secretOk(d.secret)) return fnResp(403, d.secretInUrl ? { ok: false, error: 'forbidden', note: 'код в адресе не принимается (коллектор 3.19): программа передаёт его в теле запроса' } : { ok: false, error: 'forbidden' });
      if (d.action === 'status') {
        const iam = await iamToken(context);
        const raw = await s3get(STATUS_KEY, iam);
        return fnResp(200, raw ? JSON.parse(raw) : { ok: true, empty: true, note: 'сбор ещё не запускался' });
      }
      if (d.action === 'linksput') {
        const clean = sanitizeLinksPack(d.body.links || d.body.pack || d.body);
        // v3.18: пустой список дел — тоже перечень (программа сняла с наблюдения последнее дело); неверный формат — отказ, как прежде
        if (!clean) return fnResp(400, { ok: false, error: 'ожидается выгрузка CRM (format=crm-advokat-links) с делами и ссылками' });
        const iam = await iamToken(context), sent = d.body.links || d.body.pack || d.body;
        // v3.45: программа до 437 поля matWatch не знает — прежний перечень наблюдения остаётся; снять всё — пустым списком
        if (!Array.isArray(sent.matWatch)) { const was = await s3get(LINKS_KEY, iam), old = was ? sanitizeLinksPack(jsonOf(was)) : null; if (old) clean.matWatch = old.matWatch; }
        await s3put(LINKS_KEY, JSON.stringify(clean, null, 1), iam);
        return fnResp(200, { ok: true, cases: clean.cases.length, weekly: clean.weekly.length, matWatch: clean.matWatch.length, savedAt: new Date().toISOString() });
      }
      if (d.action === 'collect') {
        // v3.43: cont — продолжить незаконченный сбор, budgetMs — время этой части: программа просит короткими частями, каждая сохраняется
        const ms = Number(d.body.budgetMs), done = await cloudCollect(context, 'manual', { cont: !!d.body.cont, budgetMs: ms > 0 ? Math.max(30000, Math.min(480000, ms)) : 0 });
        return fnResp(200, done);
      }
      if (d.action === 'collectone') return fnResp(200, await collectOne(d.body)); // v3.7
      if (d.action === 'bridgecheck') return fnResp(200, await bridgeCheck(d.body)); // v3.15
      if (d.action === 'courtsearch') return fnResp(200, await courtSearch(d.body)); // v3.28
      // v3.36 (O-292): дело в апелляции и кассации по УИД
      if (d.action === 'uidsearch') return fnResp(200, await uidSearch(d.body));
      if (d.action === 'mycases') return fnResp(200, await myCases(d.body)); // v3.47
      if (d.action === 'captcha') return fnResp(200, await captchaForm(d.body)); // v3.49
      // v3.45 (O-380): материалы по УИД — что найдено и проверка одного дела сейчас
      if (d.action === 'matstate') return fnResp(200, { ok: true, items: await matState(await iamToken(context)), ver: COLLECTOR_VER });
      if (d.action === 'matcheck') return fnResp(200, await matCheck(d.body, context));
      // v3.67 (O-376): наблюдение за лицом
      if (/^person(put|state|check)$/.test(d.action)) return fnResp(200, await pwAction(d.body, context));
      // v3.33 (O-178): контакты суда
      if (d.action === 'courtinfo') return fnResp(200, await courtInfo(d.body, context));
      // v3.34 (O-276): реквизиты госпошлины
      if (d.action === 'courtfee') return fnResp(200, await courtFee(d.body, context));
      // v3.40 (O-319, п. 4): ЕГРЮЛ / ЕГРИП по ИНН
      if (d.action === 'egrul') return fnResp(200, await egrul(d.body));
      if (d.action === 'links') return fnResp(200, await links(d.body));
      if (d.action === 'egrname') return fnResp(200, await egrName(d.body));
      return fnResp(400, { ok: false, error: 'unknown_action' });
    }
    // v3.45 (O-380): материалы — до сбора дел, коротко: после него времени может не остаться
    const began = Date.now(); await matWatchRun(context, Math.min(75000, fnLeft(context) * 0.15));
    // v3.67 (O-376): лица — немного до сбора дел и остаток времени после него
    await pwTimer(context, Math.min(60000, fnLeft(context) * 0.12));
    const done = await cloudCollect(context, 'timer');
    await pwTimer(context, Math.min(120000, began + (Number(ENV.BUDGET_MS) || 480000) - Date.now() - 20000, fnLeft(context) - 30000));
    // v3.34 (O-276): ежемесячный опрос реквизитов госпошлины — после сбора дел
    await courtFeePoll(context, began + (Number(ENV.BUDGET_MS) || 480000));
    return fnResp(200, done);
  } catch (e) {
    console.log('handler error: ' + ((e && e.stack) || e));
    return fnResp(500, { ok: false, error: String((e && e.message) || e) });
  }
}

// Локальный запуск — только когда файл вызван напрямую (в облаке модуль импортируется мостиком)
const IS_MAIN = (() => { try { return !!process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]); } catch (e) { return false; } })();
if (TEST) runTests(); else if (IS_MAIN) main();
