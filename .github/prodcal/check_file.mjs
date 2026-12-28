// check_file.mjs <прежний calendar.json> <новый calendar.json> — последняя проверка перед публикацией. Печатает изменившиеся годы.
// Отказ (код 1): не тот формат; пропал прежний год; изменён год вне «прошлый, текущий, следующий»; год противоречит ст. 112 ТК РФ.
import fs from 'node:fs';
import { checkLaw, isWeekend } from './build_prodcal.mjs';
const stop = m => { console.error('СТОП: ' + m); process.exit(1); };
const [, , prevPath, newPath] = process.argv, body = fs.readFileSync(newPath, 'utf8');
if (body.length > 100000) stop('файл больше 100 КБ');
const prev = fs.existsSync(prevPath) ? JSON.parse(fs.readFileSync(prevPath, 'utf8')) : { years: {} }, now = JSON.parse(body);
if (now.format !== 1 || now.country !== 'ru' || !now.years || typeof now.years !== 'object') stop('не тот формат файла');
const y0 = Number(process.env.PRODCAL_YEAR || new Date().getFullYear()), changed = [];
for (const y of Object.keys(prev.years)) if (!now.years[y]) stop('пропал год ' + y);
for (const [y, d] of Object.entries(now.years)) {
  if (JSON.stringify(d) === JSON.stringify(prev.years[y])) continue;
  if (!/^\d{4}$/.test(y) || Math.abs(Number(y) - y0) > 1) stop('неожиданный год ' + y);
  for (const k of ['off', 'work', 'short']) if (!Array.isArray(d[k]) || !d[k].every(x => typeof x === 'string' && new RegExp('^' + y + '-\\d\\d-\\d\\d$').test(x))) stop(y + ': неверные даты в «' + k + '»');
  if (d.off.some(isWeekend) || !d.work.every(isWeekend)) stop(y + ': перепутаны будни и выходные');
  const probs = checkLaw(Number(y), d); if (probs.length) stop(y + ': ' + probs.join('; '));
  changed.push(y);
}
console.log(changed.join(', ') || 'без изменений');
