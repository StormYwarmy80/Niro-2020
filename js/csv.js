// Imports logs from OBD Fusion or similar apps by matching column names, not positions.
import { SIGNALS } from './signals.js';
const MAP = [
  ['rpm', /engine (rpm|speed)|\brpm\b/i], ['speed', /vehicle speed|^speed/i], ['coolant', /coolant/i], ['oil', /oil temp/i], ['load', /calculated.*load|engine load/i],
  ['v12', /control module voltage|adapter voltage|battery voltage/i], ['stft', /short.?term.*trim.*(bank 1|b1)|^short.?term.*trim/i], ['ltft', /long.?term.*trim.*(bank 1|b1)|^long.?term.*trim/i],
  ['intake', /intake air temp/i], ['maf', /mass air ?flow|\bmaf\b/i], ['fuel', /fuel (tank )?level/i], ['catalyst', /catalyst temp/i], ['ambient', /ambient/i], ['soc', /state of charge|hybrid.*battery.*(charge|life)/i],
];
export function splitCsv(text) {
  const rows = [[]]; let cell = '', q = false;
  const firstLine = text.slice(0, text.search(/[\r\n]|$/));
  const sep = [',', ';', '\t'].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (ch === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else if (ch !== '\r') cell += ch;
  }
  rows.at(-1).push(cell);
  return rows.filter(r => r.some(c => c.trim()));
}
const convert = (unit, head) => {
  if (unit === '°C' && /°\s?F|\(F\)|fahrenheit|deg\.? ?F/i.test(head)) return v => (v - 32) * 5 / 9;
  if (unit === 'km/h' && /mph|mi\/h/i.test(head)) return v => v * 1.609344;
  if (unit === 'g/s' && /lb\/min/i.test(head)) return v => v * 7.55987;
  return v => v;
};
export function importCsv(text, fallbackStart = Date.now()) {
  const rows = splitCsv(text.replace(/^\uFEFF/, ''));
  const h = rows.findIndex(r => r.filter(c => MAP.some(([, re]) => re.test(c))).length >= 1 && r.length > 1);
  if (h < 0) throw new Error('No columns I recognise in this file.');
  const head = rows[h].map(c => c.trim()), used = new Set(), cols = [], ignored = [];
  let time = -1;
  head.forEach((name, i) => {
    if (time < 0 && /time|date/i.test(name) && !/run ?time|since/i.test(name)) { time = i; return; }
    const m = MAP.find(([id, re]) => !used.has(id) && re.test(name));
    if (m) { used.add(m[0]); cols.push({ i, id: m[0], f: convert(SIGNALS[m[0]].unit, name) }); } else if (name) ignored.push(name);
  });
  const ms = /\(ms\)|millis/i.test(head[time] ?? '');
  const samples = []; let base = null;
  for (const r of rows.slice(h + 1)) {
    const s = {};
    for (const c of cols) { const v = parseFloat(r[c.i]); if (Number.isFinite(v)) s[c.id] = Math.round(c.f(v) * 1000) / 1000; }
    if (!Object.keys(s).length) continue;
    const raw = (r[time] ?? '').trim();
    let t;
    if (raw && !isNaN(raw)) { const n = +raw * (ms ? 1 : 1000); t = n > 1e11 ? n : +raw > 1e11 ? +raw : fallbackStart + n; }
    else t = Date.parse(raw);
    if (!Number.isFinite(t)) t = (base ??= fallbackStart) + samples.length * 1000;
    samples.push({ t, ...s });
  }
  if (!samples.length) throw new Error('The file has headings but no readings.');
  return { samples, matched: cols.map(c => c.id), ignored };
}
