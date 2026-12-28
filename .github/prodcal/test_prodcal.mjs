// prodcal/test_prodcal.mjs — проверки сборщика производственного календаря (14.10.2026). Требования:
// 1) xmlcalendar разбирается по README репозитория: t=1 — нерабочий (в файл — только будни), t=2 — рабочий сокращённый (суббота с t=2 —
//    рабочая), t=3 — рабочий выходной; год в файле должен совпадать с запрошенным;
// 2) isdayoff.ru: строка 0/1/2 на каждый день года; длина не равна числу дней года или посторонние знаки — ошибка, а не пустой год;
// 3) ст. 112 ТК РФ: праздник в будни, отмеченный рабочим, — отказ; праздник, объявленный рабочим, — отказ; баланс «нерабочие будни минус
//    рабочие выходные» не равен праздникам в будни, выходным, совпавшим с праздниками, и двум январским — отказ (указ о нерабочих днях,
//    пропуск); перенос Правительством выходного, совпавшего с праздником, на другой день (2025: 23.02 → 08.05) — не отказ;
// 4) год публикуется, только если оба источника его дали и совпали по нерабочим будням и рабочим выходным; есть только в одном — ждёт,
//    на сайте остаётся прежнее; расхождение — не публикуется, прежнее остаётся, в отчёте названы расходящиеся дни;
// 5) то же содержимое, что на сайте, — «без изменений» (файл не меняется, дата обновления прежняя); прежние годы не теряются;
//    основание (постановление) — из basis.json;
// 6) расчёт по ст. 112 ТК для лет без постановления: 2028 — 03–07.01 нерабочие, 04.11 (суббота) → 06.11.
import { parseXmlcal, parseIsdayoff, checkLaw, compareYear, buildFile, reportText, lawYear, addDay, isWeekend, daysInYear } from './build_prodcal.mjs';
let passed = 0, failed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.log('  ПРОВАЛ:', m); } };
const thr = f => { try { f(); return null; } catch (e) { return e; } };

// данные xmlcalendar (github.com/xmlcalendar/data, ru/2027 и ru/2025) — как в репозитории
const X2027 = `<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" lang="ru" date="2026.09.30" country="ru"><holidays><holiday id="1" title="Новогодние каникулы"/></holidays><days>
<day d="01.01" t="1" h="1"/><day d="01.02" t="1" h="1"/><day d="01.03" t="1" h="1"/><day d="01.04" t="1" h="1"/><day d="01.05" t="1" h="1"/>
<day d="01.06" t="1" h="1"/><day d="01.07" t="1" h="2"/><day d="01.08" t="1" h="1"/><day d="02.20" t="2"/><day d="02.22" t="1" f="02.20"/>
<day d="02.23" t="1" h="3"/><day d="03.08" t="1" h="4"/><day d="04.30" t="2"/><day d="05.01" t="1" h="5"/><day d="05.03" t="1" f="05.01"/>
<day d="05.09" t="1" h="6"/><day d="05.10" t="1" f="05.09"/><day d="06.11" t="2"/><day d="06.12" t="1" h="7"/><day d="06.14" t="1" f="06.12"/>
<day d="11.03" t="2"/><day d="11.04" t="1" h="8"/><day d="11.05" t="1" f="01.02"/><day d="12.31" t="1" f="01.03"/></days></calendar>`;
const X2025 = `<calendar year="2025" lang="ru" date="2024.12.01"><days><day d="01.01" t="1" h="1"/><day d="01.02" t="1" h="1"/><day d="01.03" t="1" h="1"/>
<day d="01.04" t="1" h="1"/><day d="01.05" t="1" h="1"/><day d="01.06" t="1" h="1"/><day d="01.07" t="1" h="2"/><day d="01.08" t="1" h="1"/>
<day d="02.23" t="1" h="3"/><day d="03.07" t="2"/><day d="03.08" t="1" h="4"/><day d="04.30" t="2"/><day d="05.01" t="1" h="5"/>
<day d="05.02" t="1" f="01.04"/><day d="05.08" t="1" f="02.23"/><day d="05.09" t="1" h="6"/><day d="06.11" t="2"/><day d="06.12" t="1" h="7"/>
<day d="06.13" t="1" f="03.08"/><day d="11.01" t="2"/><day d="11.03" t="1" f="11.01"/><day d="11.04" t="1" h="8"/><day d="12.31" t="1" f="01.05"/></days></calendar>`;
// строка isdayoff.ru из набора дней (так сервис отдаёт год)
const idfOf = (y, d) => { const off = new Set(d.off), work = new Set(d.work), sh = new Set(d.short); let s = '', iso = y + '-01-01'; for (let i = 0; i < daysInYear(y); i++, iso = addDay(iso)) s += sh.has(iso) ? '2' : off.has(iso) ? '1' : isWeekend(iso) && !work.has(iso) ? '1' : '0'; return s; };

// 1) xmlcalendar
const x27 = parseXmlcal(X2027, 2027);
ok(x27.off.join() === ['2027-01-01', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-02-22', '2027-02-23', '2027-03-08', '2027-05-03', '2027-05-10', '2027-06-14', '2027-11-04', '2027-11-05', '2027-12-31'].join(), 'xmlcalendar 2027: нерабочие будни — праздники и переносы (постановление № 1187), выходные в список не входят');
ok(x27.work.join() === '2027-02-20' && x27.short.includes('2027-02-20') && x27.short.includes('2027-11-03'), 'xmlcalendar: суббота 20.02.2027 с t=2 — рабочая и сокращённая');
ok(/нет календаря на 2026/.test((thr(() => parseXmlcal(X2027, 2026)) || {}).message || ''), 'xmlcalendar: файл другого года не принимается');
ok(!!thr(() => parseXmlcal(X2027.replace('t="1" h="5"', 't="7" h="5"'), 2027)), 'xmlcalendar: неизвестный тип дня — ошибка');
// 2) isdayoff
const s27 = idfOf(2027, x27), i27 = parseIsdayoff(s27, 2027);
ok(JSON.stringify(i27) === JSON.stringify(x27), 'isdayoff: строка года разбирается в те же нерабочие будни, рабочие выходные и сокращённые дни');
ok(/365/.test((thr(() => parseIsdayoff(s27.slice(1), 2027)) || {}).message || '') && !!thr(() => parseIsdayoff('101', 2027)) && !!thr(() => parseIsdayoff(s27.replace('0', '4'), 2027)), 'isdayoff: неполный год, «101» (нет данных) и посторонние коды — ошибка');
// 3) ст. 112 ТК
ok(checkLaw(2027, x27).length === 0, '2027 по данным источника согласуется со ст. 112 ТК РФ');
const x25 = parseXmlcal(X2025, 2025);
ok(checkLaw(2025, x25).length === 0 && !x25.off.includes('2025-02-24') && x25.off.includes('2025-05-08'), '2025: перенос Правительством выходного, совпавшего с 23.02, на 08.05 — не отказ');
const noFeb = { ...x27, off: x27.off.filter(d => d !== '2027-02-23') };
ok(checkLaw(2027, noFeb).some(p => /23\.02\.2027.*рабочим днём/.test(p)), 'праздник в будни, отмеченный рабочим, — отказ');
ok(checkLaw(2027, { ...x27, work: ['2027-05-01'] }).some(p => /01\.05\.2027 объявлен рабочим/.test(p)), 'праздник, объявленный рабочим, — отказ');
const extra = { ...x27, off: [...x27.off, '2027-04-12'].sort() };
ok(checkLaw(2027, extra).some(p => /разница 15.*— 14.*указом/.test(p)), 'лишний нерабочий будень (указ о нерабочих днях) — отказ с объяснением');
const lessX = { ...x27, off: x27.off.filter(d => d !== '2027-12-31') };
ok(checkLaw(2027, lessX).some(p => /не хватает/.test(p)), 'пропущенный перенос (31.12.2027) — отказ');
ok(checkLaw(2027, { ...x27, off: [...x27.off, '2027-01-09'] }).some(p => /неверная запись нерабочего будня: 2027-01-09/.test(p)), 'выходной в списке нерабочих будней — отказ');
// 6) расчёт по закону
const L28 = lawYear(2028);
ok(['2028-01-03', '2028-01-04', '2028-01-05', '2028-01-06', '2028-01-07', '2028-11-06'].every(d => L28.off.includes(d)) && !L28.off.includes('2028-01-08') && L28.moved.some(([h, d]) => h === '2028-11-04' && d === '2028-11-06'), '2028: 03–07.01 нерабочие, 08.01 — суббота, 04.11 (суббота) → 06.11');

// 4), 5) сборка файла
const basis = { 2027: 'постановление Правительства РФ от 17.09.2026 № 1187' };
const prev = { format: 1, updated: '2026-09-01', years: { 2026: { off: ['2026-01-01'], work: [], short: [], basis: 'старое' } } };
{ const { file, rep, changed } = buildFile(prev, { 2027: { xmlcal: x27, isdayoff: i27 } }, basis, '2026-10-14');
  ok(changed && rep.published.some(p => p.year === '2027' && p.added) && file.years['2027'].off.includes('2027-11-05') && file.years['2027'].basis === basis[2027] && file.updated === '2026-10-14', 'оба источника совпали — год опубликован с основанием, дата обновления — сегодня');
  ok(file.years['2026'] && file.years['2026'].basis === 'старое' && Object.keys(file.years).join() === '2026,2027', 'прежний год из файла на сайте не потерян, годы по порядку');
  const again = buildFile(file, { 2027: { xmlcal: x27, isdayoff: i27 } }, basis, '2026-10-21');
  ok(!again.changed && again.rep.same.some(p => p.year === '2027') && again.file.updated === '2026-10-14', 'то же содержимое — без изменений, дата обновления прежняя'); }
{ const { file, rep, changed } = buildFile(prev, { 2027: { xmlcal: x27, isdayoffErr: 'isdayoff.ru: HTTP 503' } }, basis, '2026-10-14');
  ok(!changed && !file.years['2027'] && rep.pending.some(p => p.year === '2027' && /503/.test(p.why)), 'год только в одном источнике — ждёт второго, не публикуется'); }
{ const other = { ...i27, off: i27.off.filter(d => d !== '2027-11-05'), work: [] };
  const { file, rep, changed } = buildFile({ years: { 2027: { off: ['x'], work: [], short: [] } } }, { 2027: { xmlcal: x27, isdayoff: other } }, basis, '2026-10-14');
  ok(!changed && file.years['2027'].off[0] === 'x' && rep.mismatch.some(m => m.year === '2027' && m.diff.some(t => /05\.11\.2027 — только в xmlcalendar/.test(t)) && m.diff.some(t => /рабочий выходной 20\.02\.2027 — только в xmlcalendar/.test(t))), 'источники расходятся — год не публикуется, прежнее остаётся, расходящиеся дни названы');
  ok(/05\.11\.2027 — только в xmlcalendar/.test(reportText(rep, '2026-10-14')), 'отчёт называет расходящиеся дни'); }
{ const bad = { ...x27, off: [...x27.off, '2027-04-12'].sort() };
  const { rep, changed } = buildFile({}, { 2027: { xmlcal: bad, isdayoff: parseIsdayoff(idfOf(2027, bad), 2027) } }, basis, '2026-10-14');
  ok(!changed && rep.mismatch.some(m => m.probs.some(p => /указом/.test(p))), 'источники совпали, но противоречат ст. 112 ТК — не публикуется'); }
ok(compareYear(x27, i27).length === 0, 'совпадающие источники — расхождений нет');

console.log(`Итог: ${passed} пройдено, ${failed} провалено`);
process.exit(failed ? 1 : 0);
