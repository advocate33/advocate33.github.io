// prodcal/build_prodcal.mjs — сборщик производственного календаря для программы: файл dist/calendar.json на сайте программы.
// Решение пользователя 14.10.2026 («делай как предлагаешь»): рабочие и нерабочие дни обновляются сами, без ручного ввода.
// Официального машиночитаемого источника нет: постановление Правительства о переносе выходных публикуется текстом. Поэтому
// берутся два независимых неофициальных источника — xmlcalendar (github.com/xmlcalendar/data) и isdayoff.ru — и год публикуется,
// только если:
//  1) оба источника дали год и совпали по нерабочим будням и по рабочим субботам и воскресеньям;
//  2) год согласуется со ст. 112 ТК РФ: праздники ч. 1, выпавшие на будни, — нерабочие; праздник не объявлен рабочим; разница «нерабочие
//     будни минус рабочие выходные» равна числу праздников в будни плюс выходных, совпавших с праздниками (ч. 2: кроме январских — на
//     следующий рабочий день, но Правительство вправе перенести и их, ч. 5: в 2025 году 23.02 → 08.05 и 08.03 → 13.06 — проверено по
//     данным 2013–2027), плюс два январских выходных, которые переносит Правительство. Перенос по ч. 2 на конкретный день не требуется.
// Год, который есть только в одном источнике, ждёт второго — на сайте остаётся прежнее. Расхождение источников или нарушение
// ст. 112 — год не публикуется, в отчёте сказано, что именно разошлось (workflow заводит задачу). Каждый год проверяется сам по себе.
// Формат файла (format 1): { format, country, updated, sources, years: { "ГГГГ": { off, work, short, basis } } }
//   off — нерабочие будние дни (праздники и перенесённые выходные); work — рабочие субботы и воскресенья; short — сокращённые
//   рабочие дни (для сведения); basis — постановление о переносе выходных (prodcal/basis.json вписывает автор, когда оно известно).
// Запуск: node prodcal/build_prodcal.mjs <папка для итогов>. Чистые функции экспортируются для prodcal/test_prodcal.mjs.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const SOURCES = {
  xmlcal: y => `https://raw.githubusercontent.com/xmlcalendar/data/master/ru/${y}/calendar.xml`,
  isdayoff: y => `https://isdayoff.ru/api/getdata?year=${y}&pre=1&cc=ru`,
  site: 'https://advocate33.github.io/dist/calendar.json',
};
export const SOURCE_NAMES = ['xmlcalendar (github.com/xmlcalendar/data)', 'isdayoff.ru'];
// ч. 1 ст. 112 ТК РФ: нерабочие праздничные дни
export const HOLIDAYS = ['01-01', '01-02', '01-03', '01-04', '01-05', '01-06', '01-07', '01-08', '02-23', '03-08', '05-01', '05-09', '06-12', '11-04'];

const pad = n => String(n).padStart(2, '0');
export const isoOf = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const dowOf = iso => new Date(iso + 'T00:00:00Z').getUTCDay();
export const isWeekend = iso => { const w = dowOf(iso); return w === 0 || w === 6; };
export const addDay = (iso, n = 1) => { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const validIso = iso => /^\d{4}-\d{2}-\d{2}$/.test(iso) && !isNaN(Date.parse(iso + 'T00:00:00Z')) && new Date(iso + 'T00:00:00Z').toISOString().slice(0, 10) === iso;
export const daysInYear = y => ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365);
export const fmt = iso => iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4);
const norm = o => ({ off: [...o.off].sort(), work: [...o.work].sort(), short: [...o.short].sort() });

// ── ст. 112 ТК РФ: что закон определяет сам (без постановления Правительства) ──
export function lawYear(y) {
  const holidays = HOLIDAYS.map(md => y + '-' + md), hs = new Set(holidays), off = new Set(), moved = [];
  holidays.forEach(h => { if (!isWeekend(h)) off.add(h); });
  // ч. 2: выходной, совпавший с праздником, переносится на следующий после праздничного рабочий день (январские — не по этой части)
  holidays.filter(h => h.slice(5, 7) !== '01').forEach(h => {
    if (!isWeekend(h)) return;
    let d = addDay(h); while (isWeekend(d) || hs.has(d) || off.has(d)) d = addDay(d);
    off.add(d); moved.push([h, d]);
  });
  return { holidays, off: [...off].sort(), moved };
}

// ── разбор источников ──
// xmlcalendar: <day d="ММ.ДД" t="1|2|3" …/>; t=1 — выходной, t=2 — рабочий сокращённый (любой день недели), t=3 — рабочий выходной;
// суббота и воскресенье без записи — выходные (README репозитория)
export function parseXmlcal(text, y) {
  const m = /<calendar\b[^>]*\byear="(\d{4})"/.exec(String(text || ''));
  if (!m || Number(m[1]) !== y) throw new Error('xmlcalendar: в файле нет календаря на ' + y + ' год');
  const out = { off: new Set(), work: new Set(), short: new Set() };
  for (const d of String(text).matchAll(/<day\b([^>]*)>/g)) {
    const a = d[1], dm = /\bd="(\d{2})\.(\d{2})"/.exec(a), tm = /\bt="(\d)"/.exec(a);
    if (!dm || !tm) throw new Error('xmlcalendar: непонятная запись ' + d[0]);
    const iso = isoOf(y, Number(dm[1]), Number(dm[2]));
    if (!validIso(iso)) throw new Error('xmlcalendar: неверная дата ' + d[0]);
    const we = isWeekend(iso);
    if (tm[1] === '1') { if (!we) out.off.add(iso); }
    else if (tm[1] === '2') { out.short.add(iso); if (we) out.work.add(iso); }
    else if (tm[1] === '3') { if (we) out.work.add(iso); }
    else throw new Error('xmlcalendar: неизвестный тип дня ' + d[0]);
  }
  return norm(out);
}
// isdayoff.ru /api/getdata?year=…&pre=1: строка по дню на каждый день года — 0 рабочий, 1 нерабочий, 2 сокращённый рабочий
export function parseIsdayoff(text, y) {
  const s = String(text || '').trim();
  if (!/^[012]+$/.test(s)) throw new Error('isdayoff.ru: ответ не похож на календарь — ' + s.slice(0, 40));
  if (s.length !== daysInYear(y)) throw new Error('isdayoff.ru: в ответе ' + s.length + ' дней вместо ' + daysInYear(y));
  const out = { off: new Set(), work: new Set(), short: new Set() };
  let iso = y + '-01-01';
  for (let i = 0; i < s.length; i++, iso = addDay(iso)) {
    const we = isWeekend(iso), c = s[i];
    if (c === '1') { if (!we) out.off.add(iso); }
    else { if (c === '2') out.short.add(iso); if (we) out.work.add(iso); }
  }
  return norm(out);
}

// ── проверки ──
export function checkLaw(y, data) {
  const L = lawYear(y), off = new Set(data.off), work = new Set(data.work), probs = [];
  L.holidays.forEach(h => {
    if (!isWeekend(h) && !off.has(h)) probs.push('праздник ' + fmt(h) + ' (ч. 1 ст. 112 ТК РФ) отмечен рабочим днём');
    if (work.has(h)) probs.push('праздник ' + fmt(h) + ' объявлен рабочим выходным');
  });
  data.off.forEach(d => { if (!d.startsWith(y + '-') || isWeekend(d)) probs.push('неверная запись нерабочего будня: ' + d); });
  data.work.forEach(d => { if (!d.startsWith(y + '-') || !isWeekend(d)) probs.push('неверная запись рабочего выходного: ' + d); });
  // баланс: каждый перенос Правительства — минус будень плюс выходной; праздник в будни и перенос выходного, совпавшего с праздником, — плюс будень
  const expected = L.holidays.filter(h => !isWeekend(h)).length + L.moved.length + 2, balance = data.off.length - data.work.length;
  if (balance !== expected) probs.push('нерабочих будней ' + data.off.length + ', рабочих выходных ' + data.work.length + ': разница ' + balance + ', а по ст. 112 ТК РФ (праздники в будни, выходные, совпавшие с праздниками, и два январских) — ' + expected + (balance > expected ? '; возможно, есть дни, объявленные нерабочими указом, — проверьте' : '; не хватает нерабочих дней — проверьте'));
  return probs;
}
export function compareYear(a, b) {
  const diff = [], side = (x, y) => x.filter(d => !y.includes(d));
  side(a.off, b.off).forEach(d => diff.push('нерабочий ' + fmt(d) + ' — только в xmlcalendar'));
  side(b.off, a.off).forEach(d => diff.push('нерабочий ' + fmt(d) + ' — только в isdayoff.ru'));
  side(a.work, b.work).forEach(d => diff.push('рабочий выходной ' + fmt(d) + ' — только в xmlcalendar'));
  side(b.work, a.work).forEach(d => diff.push('рабочий выходной ' + fmt(d) + ' — только в isdayoff.ru'));
  return diff;
}
const sameYear = (a, b) => !!a && !!b && JSON.stringify([a.off, a.work, a.short, a.basis || '']) === JSON.stringify([b.off, b.work, b.short, b.basis || '']);

// ── сборка файла: prev — опубликованный файл (или {}), got — { год: { xmlcal, xmlcalErr, isdayoff, isdayoffErr } } ──
export function buildFile(prev, got, basis, today) {
  const prevYears = (prev && prev.years && typeof prev.years === 'object') ? prev.years : {};
  const years = Object.assign({}, prevYears), rep = { published: [], same: [], pending: [], mismatch: [], unavailable: [] };
  for (const ys of Object.keys(got).sort()) {
    const y = Number(ys), g = got[ys];
    if (g.xmlcal && g.isdayoff) {
      const diff = compareYear(g.xmlcal, g.isdayoff), probs = checkLaw(y, g.xmlcal).concat(checkLaw(y, g.isdayoff).map(p => p + ' (isdayoff.ru)'));
      if (diff.length || probs.length) { rep.mismatch.push({ year: ys, diff, probs: [...new Set(probs)] }); continue; }
      const shortDiff = compareYear({ off: g.xmlcal.short, work: [] }, { off: g.isdayoff.short, work: [] }).map(t => t.replace('нерабочий', 'сокращённый'));
      const rec = { off: g.xmlcal.off, work: g.xmlcal.work, short: g.xmlcal.short, basis: (basis && basis[ys]) || '' };
      if (sameYear(prevYears[ys], rec)) rep.same.push({ year: ys, shortDiff }); else { years[ys] = rec; rep.published.push({ year: ys, added: !prevYears[ys], shortDiff }); }
    } else if (g.xmlcal || g.isdayoff) {
      rep.pending.push({ year: ys, have: g.xmlcal ? SOURCE_NAMES[0] : SOURCE_NAMES[1], why: (g.xmlcal ? g.isdayoffErr : g.xmlcalErr) || 'года нет' });
    } else if (g.xmlcalErr || g.isdayoffErr) rep.unavailable.push({ year: ys, why: [g.xmlcalErr, g.isdayoffErr].filter(Boolean).join('; ') });
  }
  const changed = rep.published.length > 0;
  const sorted = {}; Object.keys(years).sort().forEach(k => { sorted[k] = years[k]; });
  const file = { format: 1, country: 'ru', updated: changed ? today : ((prev && prev.updated) || today), sources: SOURCE_NAMES, years: sorted };
  return { file, rep, changed };
}
export function reportText(rep, today) {
  const L = ['# Производственный календарь — сборка ' + fmt(today), ''];
  if (rep.published.length) L.push('Опубликовано: ' + rep.published.map(p => p.year + (p.added ? ' (новый год)' : ' (изменился)')).join(', '));
  if (rep.same.length) L.push('Без изменений: ' + rep.same.map(p => p.year).join(', '));
  rep.pending.forEach(p => L.push('Ждёт второго источника: ' + p.year + ' — есть только в ' + p.have + ' (' + p.why + ')'));
  rep.unavailable.forEach(p => L.push('Источники не ответили: ' + p.year + ' — ' + p.why));
  rep.mismatch.forEach(m => { L.push('', '## ' + m.year + ' — не опубликован: источники расходятся или противоречат ст. 112 ТК РФ'); m.diff.concat(m.probs).forEach(t => L.push('- ' + t)); });
  rep.published.concat(rep.same).filter(p => p.shortDiff && p.shortDiff.length).forEach(p => { L.push('', '## ' + p.year + ' — сокращённые дни в источниках различаются (на сроки не влияет)'); p.shortDiff.forEach(t => L.push('- ' + t)); });
  return L.join('\n') + '\n';
}

// ── сеть (только при запуске): 404 — «года нет», остальное — ошибка источника ──
async function get(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'crm-advokata-prodcal' } });
    const text = await r.text();
    if (r.status === 404) return { none: true };
    if (!r.ok) return { err: 'HTTP ' + r.status };
    if (text.length > 500000) return { err: 'ответ больше 500 КБ' };
    return { text };
  } catch (e) { return { err: String((e && e.message) || e).slice(0, 160) }; }
}
export async function main(outDir) {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' }).format(new Date());
  const y0 = Number(today.slice(0, 4)), got = {};
  for (const y of [y0 - 1, y0, y0 + 1]) {
    const g = got[y] = {};
    const a = await get(SOURCES.xmlcal(y));
    if (a.text) { try { g.xmlcal = parseXmlcal(a.text, y); } catch (e) { g.xmlcalErr = e.message; } } else if (a.err) g.xmlcalErr = 'xmlcalendar: ' + a.err;
    const b = await get(SOURCES.isdayoff(y));
    if (b.text) { try { g.isdayoff = parseIsdayoff(b.text, y); } catch (e) { g.isdayoffErr = e.message; } } else if (b.err) g.isdayoffErr = 'isdayoff.ru: ' + b.err;
  }
  const p = await get(SOURCES.site);
  if (p.err) throw new Error('файл на сайте программы не прочитан: ' + p.err);
  const prev = p.text ? JSON.parse(p.text) : {};
  const basis = JSON.parse(fs.readFileSync(new URL('./basis.json', import.meta.url), 'utf8'));
  const { file, rep, changed } = buildFile(prev, got, basis, today);
  fs.mkdirSync(outDir, { recursive: true });
  const body = JSON.stringify(file, null, 1) + '\n';
  fs.writeFileSync(path.join(outDir, 'calendar.json'), body);
  // сумма файла — в отчёт и журнал запуска: по ней сверяется файл, опубликованный на сайте
  const text = reportText(rep, today) + '\nSHA-256 calendar.json: ' + crypto.createHash('sha256').update(body).digest('hex') + '\n';
  fs.writeFileSync(path.join(outDir, 'report.md'), text);
  fs.writeFileSync(path.join(outDir, 'summary.txt'), rep.published.map(x => x.year).join(', ') + '\n');
  const out = { changed, mismatch: rep.mismatch.length > 0, unavailable: rep.unavailable.some(x => Number(x.year) >= y0) };
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(out).map(([k, v]) => k + '=' + v).join('\n') + '\n');
  console.log(text);
  return out;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main(process.argv[2] || 'prodcal-out').catch(e => { console.error('Сборка календаря не удалась:', e.message); process.exit(1); });
}
