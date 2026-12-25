import { h } from './dom.js';
import { Elm } from './elm.js';
import { connectCx, bleAvailable } from './ble.js';
import { SimTransport } from './sim.js';
import { Reader } from './reader.js';
import { FAST, SLOW, SIGNALS } from './signals.js';
import { assess, cellStats, C2F } from './health.js';
import { describe } from './dtc.js';
import { fullScan, UNITS } from './scan.js';
import { importCsv } from './csv.js';
import { Store } from './store.js';
import { lineChart, cellChart } from './chart.js';

const $ = id => document.getElementById(id), KM = 0.621371;
const pref = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('niro:' + k)) ?? d; } catch { return d; } }, set: (k, v) => localStorage.setItem('niro:' + k, JSON.stringify(v)) };
const S = { tab: 'Health', demo: pref.get('demo', false), elm: null, reader: null, busy: null, live: null, rec: null, log: [] };
let store = new Store(S.demo), data = { checks: [], drives: [], service: [], scans: [] };

// ---- formatting (stored metric, shown US) ----
const UNIT = { '°C': ['°F', C2F, 0], km: ['mi', v => v * KM, 0], 'km/h': ['mph', v => v * KM, 0], V: ['V', v => v, 1], '%': ['%', v => v, 0], A: ['A', v => v, 1], psi: ['psi', v => v, 1], 'g/s': ['g/s', v => v, 1] };
const show = (id, v) => { const u = SIGNALS[id].unit, [n, f, d] = UNIT[u] ?? [u, x => x, 0]; return { v: f(v), unit: n, digits: d, text: f(v).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: u === 'V' ? 1 : 0 }) }; };
const day = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), clock = t => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const num = v => typeof v === 'number' && Number.isFinite(v);
let toastTimer; const toast = m => { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000); };
const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { if (e.name !== 'NotFoundError') toast(e.message || String(e)); } finally { render(); } };
function ask(title, body, yes, form) {
  return new Promise(ok => { const d = $('dlg'); d.replaceChildren(h('h2', {}, title), h('div', {}, body), h('div', { class: 'row' }, h('button', { onclick: () => d.close('') }, 'Cancel'), h('button', { class: 'primary', onclick: () => d.close('y') }, yes)));
    d.onclose = () => ok(d.returnValue === 'y' ? (form?.() ?? true) : null); d.returnValue = ''; d.showModal(); });
}
function download(name, text) { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
async function reload() { for (const k of Object.keys(data)) data[k] = await store.all(k); }

// ---- connection ----
async function connect() {
  if (S.elm) { const e = S.elm; if (S.rec) await stopLive(); e.close(); dropped(); return; }
  if (!S.demo && !bleAvailable()) return void await ask('This browser cannot use Bluetooth', h('p', {}, 'On iPhone, open this page in the free Bluefy browser. Safari and Chrome on iPhone do not allow it. You can still try the demo or import a CSV here.'), 'OK');
  $('link').textContent = 'Connecting…';
  const t = S.demo ? new SimTransport() : await connectCx();
  const elm = new Elm(t, (c, r) => { S.log.push(`${new Date().toISOString()} ${c} => ${r.trim().replace(/[\r\n]+/g, ' | ')}`); if (S.log.length > 3000) S.log.shift(); });
  elm.onClose = () => { const lost = S.elm === elm; dropped(); if (lost) toast('Adapter disconnected.'); render(); };
  try { await elm.init(); } catch (e) { elm.close(); throw e; }
  S.elm = elm; S.reader = new Reader(elm); S.name = t.name;
}
function dropped() { const r = S.rec; S.elm = S.reader = S.busy = null; S.polling = false; S.rec = null; if (r) saveDrive(r); }

async function runCheck() {
  if (!S.elm) await connect();
  if (!S.elm) return;
  if (S.polling) await stopLive();
  S.busy = { n: 0, of: 1 }; S.tab = 'Health'; render();
  try {
    const r = await S.reader.check((n, of) => { S.busy = { n, of }; const p = document.querySelector('progress'); if (p) { p.max = of; p.value = n; } });
    if (Object.keys(r).filter(k => k !== 'codes').length < 3) throw new Error('The car sent almost nothing. Make sure it is in READY, then try again.');
    await store.put('checks', { id: Date.now(), r }); await reload();
  } finally { S.busy = null; }
}

async function runScan() {
  if (!S.elm) await connect();
  if (!S.elm) return;
  if (S.polling) await stopLive();
  S.busy = { n: 0, of: 1, scan: true }; S.tab = 'Everything'; render();
  try {
    const r = await fullScan(S.elm, (n, of) => { S.busy = { n, of, scan: true }; const p = document.querySelector('progress'); if (p) { p.max = of; p.value = n; } });
    if (!r.modules.length) throw new Error('Nothing answered. Make sure the car is in READY, then try again.');
    await store.put('scans', { id: Date.now(), ...r }); await reload();
  } finally { S.busy = null; }
}

// ---- live + recording ----
function startLive(record) {
  if (record && !S.rec) S.rec = { id: Date.now(), samples: [] };
  if (S.polling) return render();
  S.polling = true; S.live ??= {}; navigator.wakeLock?.request('screen').then(l => { S.lock = l; }).catch(() => {});
  const slow = SLOW.filter(c => c.cellsFrom == null); let i = 0;
  S.loop = (async () => {
    while (S.polling && S.reader) {
      const r = await S.reader.group([...FAST, slow[i++ % slow.length]]);
      if (!S.polling) break;
      Object.assign(S.live, r);
      if (S.rec && Object.keys(r).length) { S.rec.samples.push({ t: Date.now(), ...r }); if (S.rec.samples.length % 60 === 0) await store.put('drives', S.rec); }
      if (S.tab === 'Live' && !S.touching && !$('dlg').open) render(); // redrawing mid-tap would lose the tap
      await new Promise(f => setTimeout(f, 400));
    }
  })().catch(e => { S.polling = false; toast(e.message); }).finally(() => { S.lock?.release?.().catch(() => {}); S.lock = null; });
  render();
}
async function stopLive() { S.polling = false; await S.loop; const r = S.rec; S.rec = null; if (r) await saveDrive(r); }
async function saveDrive(r) { if (r.samples.length < 2) return; await store.put('drives', r); await reload(); render(); }

// ---- demo ----
async function setDemo(on) {
  if (S.elm) { const e = S.elm; S.elm = null; e.close(); dropped(); }
  S.demo = on; pref.set('demo', on); store = new Store(on); S.live = null; await reload();
  if (on && !data.checks.length) {
    const e = new Elm(new SimTransport({ delay: 0 })); await e.init(); const base = await new Reader(e).check(); e.close();
    for (let w = 14; w > 0; w--) { const r = structuredClone(base); r.odo -= w * 310; r.cells[40] = 3.80 - .02 * (w < 5) ; r.packTMax += Math.round(3 * Math.sin(w)); r.v12 = 14.1 + .1 * Math.sin(w * 2); r.ltft += Math.sin(w); r.tireRL += w * .25; r.codes.pending = []; await store.put('checks', { id: Date.now() - w * 7 * 864e5, r }); }
    await store.put('checks', { id: Date.now(), r: base }); await reload();
  }
}

// ---- screens ----
const ICON = { good: '✓', watch: '!', act: '✕', unknown: '?' }, WORD = { good: 'Good', watch: 'Watch', act: 'Act', unknown: 'Unknown' };
const item = (st, title, value, note, ...x) => h('div', { class: 'check' }, h('span', { class: 'ico ' + st, role: 'img', 'aria-label': WORD[st] }, ICON[st]), h('b', {}, title), h('span', { class: 'val' }, value), note && h('p', {}, note), x);
const last = () => data.checks.at(-1);
const recall = () => !pref.get('recall', false) && h('div', { class: 'card' }, item('act', 'Check recall 23V-534', '', 'The 2020 Niro Hybrid is covered by a recall for an engine-compartment fire risk in the hydraulic clutch actuator. The dealer fix is free.'),
  h('div', { class: 'row' }, h('button', { onclick: () => ask('Look up your car', h('p', {}, 'Go to nhtsa.gov/recalls and enter your VIN.'), 'OK') }, 'How to check'), h('button', { onclick: async () => { if (await ask('Mark as handled?', h('p', {}, 'Only do this if NHTSA or the dealer confirms it is not open on your car.'), 'It is handled')) { pref.set('recall', true); render(); } } }, 'It is handled')));

const VIEW = {
  Health() {
    const c = last();
    if (S.busy) return [h('p', { class: 'hero' }, 'Checking your Niro…'), h('progress', { max: S.busy.of, value: S.busy.n }), h('p', { class: 'muted' }, 'Keep the car in READY and stay parked.')];
    const go = h('div', { class: 'row' }, h('button', { class: 'primary', onclick: guard(runCheck) }, 'Run health check'));
    if (!c) return [h('p', { class: 'hero' }, 'No checks yet'), h('p', { class: 'muted' }, 'Plug the OBDLink CX in under the dash, put the car in READY while parked, then run a check.'), go, !S.demo && h('div', { class: 'row' }, h('button', { onclick: guard(() => setDemo(true)) }, 'Try it with a pretend car')), recall()];
    const list = assess(c.r, { tireTarget: pref.get('tire', 36) }), order = { act: 0, watch: 1, unknown: 2, good: 3 }; list.sort((a, b) => order[a.status] - order[b.status]);
    const n = k => list.filter(x => x.status === k).length, a = n('act'), w = n('watch'), u = n('unknown'), cs = cellStats(c.r.cells);
    return [h('p', { class: 'hero' }, a ? `${a} need${a > 1 ? '' : 's'} attention` : w ? `${w} to keep an eye on` : u ? 'No problems in what could be read' : 'No problems found'),
      h('p', { class: 'muted' }, `Checked ${day(c.id)}, ${clock(c.id)}${c.r.odo ? ' · ' + Math.round(c.r.odo * KM).toLocaleString() + ' mi' : ''}${u ? ` · ${u} not readable` : ''}`), go, recall(),
      h('div', { class: 'card' }, list.map(x => item(x.status, x.title, x.value, x.note))), cs && cellChart(c.r.cells, cs.median),
      h('p', { class: 'muted' }, 'Limits are rules of thumb, not Kia specifications. A clean result does not replace an inspection of brakes, tires, fluids or suspension.')];
  },
  Live() {
    const r = S.live, ids = Object.keys(SIGNALS).filter(k => num(r?.[k]) && !['odoKm', 'odoMi', 'odoStd'].includes(k));
    return [h('p', { class: 'muted' }, 'Start before you move, or have a passenger do it. Keep this page on screen while recording.'),
      h('div', { class: 'row' }, S.polling ? h('button', { class: 'primary', onclick: guard(stopLive) }, S.rec ? `Stop and save (${S.rec.samples.length} readings)` : 'Stop') : [h('button', { onclick: guard(async () => { if (!S.elm) await connect(); if (S.elm) startLive(false); }) }, 'Watch live'), h('button', { class: 'primary', onclick: guard(async () => { if (!S.elm) await connect(); if (S.elm) startLive(true); }) }, 'Record drive')]),
      ids.length ? h('div', { class: 'tiles' }, ids.map(k => { const f = show(k, r[k]); return h('div', { class: 'tile' }, h('span', {}, SIGNALS[k].label + (SIGNALS[k].trust === 'experimental' ? ' (unproven)' : '')), h('b', {}, f.text), ' ', h('small', {}, f.unit)); })) : h('p', {}, S.polling ? 'Waiting for the first readings…' : 'Readings appear here once you start.')];
  },
  Everything() {
    if (S.busy) return [h('p', { class: 'hero' }, 'Asking for everything…'), h('progress', { max: S.busy.of, value: S.busy.n }), h('p', { class: 'muted' }, 'Stay parked in READY and keep this page open.')];
    const s = data.scans.at(-1), go = h('div', { class: 'row' }, h('button', { class: 'primary', onclick: guard(runScan) }, 'Run full scan'));
    const intro = h('p', { class: 'muted' }, 'Asks every module for every reading in the list, plus its own fault codes. Only while parked.');
    if (!s) return [h('p', { class: 'hero' }, 'Read everything'), intro, go];
    const LV = { s: '', k: '', g: ' (unproven)' }, val = x => { const u = UNITS[x[2]] ?? [x[2], v => v]; return typeof x[1] === 'number' ? `${u[1](x[1]).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${u[0]}` : x[1]; };
    const total = s.modules.reduce((n, m) => n + m.readings.length, 0), codes = s.modules.reduce((n, m) => n + (m.codes?.length ?? 0), 0);
    const boxes = s.modules.map(m => ({ m, rows: m.readings.map(x => ({ key: x[0].toLowerCase(), el: h('tr', {}, h('td', {}, x[0] + LV[x[3]]), h('td', {}, val(x))) })) }));
    const list = boxes.map(b => { b.el = h('details', { class: 'card' }, h('summary', {}, `${b.m.name} · ${b.m.readings.length} readings${b.m.codes?.length ? ` · ${b.m.codes.length} code${b.m.codes.length > 1 ? 's' : ''}` : ''}`),
      b.m.codes == null ? item('unknown', 'Fault codes', 'Not shared', 'This module did not answer a code request. Not an all-clear.') : b.m.codes.length ? b.m.codes.map(c => item(c.active ? 'act' : 'watch', c.code, c.active ? 'Active now' : 'Stored', describe(c.code.slice(0, 5)).text)) : item('good', 'Fault codes', 'None'), h('table', {}, b.rows.map(r => r.el))); return b.el; });
    const find = h('input', { type: 'search', placeholder: 'Find a reading, such as misfire', 'aria-label': 'Find a reading', oninput: e => { const q = e.target.value.trim().toLowerCase(); for (const b of boxes) { let n = 0; for (const r of b.rows) { const hit = r.key.includes(q); r.el.hidden = !hit; n += hit; } b.el.hidden = !n && !!q; b.el.open = !!q && n > 0; } } });
    return [h('p', { class: 'hero' }, `${total} readings`), h('p', { class: 'muted' }, `From ${s.modules.length} modules, ${day(s.id)} ${clock(s.id)}. ${codes ? `${codes} module fault code${codes > 1 ? 's' : ''}.` : 'No module fault codes in those that answered.'} ${s.asked - s.answered} of ${s.asked} requests had no answer, which is normal.`), go, intro, find, list,
      h('div', { class: 'row' }, h('button', { onclick: () => download(`niro-scan-${s.id}.json`, JSON.stringify(s, null, 1)) }, 'Save this scan')), h('p', { class: 'muted' }, 'Unproven readings come from related Kia and Hyundai cars and may be wrong on yours. Do not act on one without another sign.')];
  },
  Trends() {
    const c = data.checks, series = (title, unit, get, digits, sub) => { const p = c.map(x => ({ t: x.id, v: get(x.r) })).filter(q => num(q.v)); return p.length > 1 && lineChart({ title, sub, unit, digits, points: p, time: day }); };
    const charts = [series('Hybrid battery cell gap', 'mV', r => cellStats(r.cells)?.spread, 0, 'Flat is healthy. Steadily rising is not.'), series('Hottest battery module', '°F', r => num(r.packTMax) ? C2F(r.packTMax) : null, 0), series('12 V system', 'V', r => r.v12, 1), series('Long-term fuel trim', '%', r => r.ltft, 1, 'Near zero is best.'), series('Lowest tire', 'psi', r => { const t = [r.tireFL, r.tireFR, r.tireRL, r.tireRR].filter(num); return t.length ? Math.min(...t) : null; }, 1)].filter(Boolean);
    return [h('h2', {}, 'Between checks'), charts.length ? charts : h('p', { class: 'muted' }, 'Trends appear after two health checks. Once a week is plenty; do them in similar conditions.'),
      h('h2', {}, 'Drives'), h('div', { class: 'row' }, h('label', { class: 'file' }, 'Import CSV', h('input', { type: 'file', accept: '.csv,text/csv,text/plain', onchange: guard(async e => { const f = e.target.files[0]; if (!f) return; const r = importCsv(await f.text(), f.lastModified); await store.put('drives', { id: Date.now(), name: f.name, samples: r.samples }); await reload(); toast(`Imported ${r.samples.length} readings: ${r.matched.map(k => SIGNALS[k].label).join(', ')}.${r.ignored.length ? ` Skipped ${r.ignored.length} other columns.` : ''}`); }) }))),
      data.drives.length ? [...data.drives].reverse().map(d => { const s = d.samples, box = h('div', {}); return h('details', { class: 'card', ontoggle: e => { if (!e.target.open || box.childNodes.length) return; box.append(...['speed', 'rpm', 'coolant', 'soc', 'packA', 'packTMax', 'v12'].map(k => { const p = s.filter(q => num(q[k])).map(q => ({ t: q.t, v: show(k, q[k]).v })); const f = p.length > 1 && show(k, 0); return f && lineChart({ title: SIGNALS[k].label, unit: f.unit, digits: f.digits, points: p, time: clock }); }).filter(Boolean), h('button', { onclick: guard(async () => { if (await ask('Delete this drive?', h('p', {}, 'This cannot be undone.'), 'Delete')) { await store.del('drives', d.id); await reload(); } }) }, 'Delete drive')); } }, h('summary', {}, `${d.name ?? 'Drive'} · ${day(s[0].t)} ${clock(s[0].t)} · ${Math.max(1, Math.round((s.at(-1).t - s[0].t) / 6e4))} min`), box); }) : h('p', { class: 'muted' }, 'No drives yet.')];
  },
  Codes() {
    const c = last(), k = c?.r.codes, m = c?.r.monitors;
    if (!k) return [h('p', { class: 'hero' }, 'Codes not read yet'), h('p', { class: 'muted' }, 'Run a health check first.')];
    const sec = (key, title, note) => [h('h2', {}, title), h('div', { class: 'card' }, k[key].length ? k[key].map(x => { const d = describe(x); return item(key === 'pending' ? 'watch' : d.level, x, '', d.text); }) : k.failed?.includes(key) ? item('unknown', 'Could not read', '', 'Not an all-clear.') : item('good', 'None', '')), h('p', { class: 'muted' }, note)];
    return [h('p', { class: 'muted' }, `From ${day(c.id)}, ${clock(c.id)}`), sec('stored', 'Confirmed', 'These turn the engine light on.'), sec('pending', 'Pending', 'Seen once, waiting for a repeat.'), sec('permanent', 'Permanent', 'Only the car can clear these, after it passes its own tests.'),
      m && [h('h2', {}, 'Emissions self-tests'), h('div', { class: 'card' }, m.list.map(x => item(x.ready ? 'good' : 'unknown', x.name, x.ready ? 'Done' : 'Not finished'))), h('p', { class: 'muted' }, 'Unfinished tests are normal after codes are cleared or the battery is disconnected, but can fail a smog check.')],
      h('div', { class: 'row' }, h('button', { disabled: !S.elm || !(k.stored.length || k.pending.length), onclick: guard(async () => { if (!await ask('Clear codes?', h('p', {}, 'This turns the light off but fixes nothing. It erases the clues a mechanic would use and resets the emissions tests. Do it only while parked.'), 'Clear codes')) return; if (S.polling) await stopLive(); if (!await S.elm.clearCodes()) throw new Error('The car refused to clear codes.'); await runCheck(); S.tab = 'Codes'; }) }, S.elm ? 'Clear codes' : 'Connect to clear codes'))];
  },
  Service() {
    const odo = data.checks.findLast(c => c.r.odo)?.r.odo, mi = odo ? odo * KM : null;
    // Starting points only: the owner's manual wins.
    const items = pref.get('service', [['oil', 'Engine oil and filter', 7500, 12], ['rotate', 'Tire rotation', 7500, 12], ['cabin', 'Cabin air filter', 15000, 12], ['fanfilter', 'Hybrid battery air intake: clean', 15000, 12], ['air', 'Engine air filter', 30000, 36], ['brake', 'Brake fluid', 30000, 36], ['pads', 'Brake pads: inspect', 7500, 12], ['plugs', 'Spark plugs', 90000, null], ['coolant', 'Coolant (engine and inverter)', 120000, 120]]);
    const rows = items.map(([id, name, every, months]) => {
      const d = data.service.filter(s => s.item === id).at(-1), leftMi = d && mi != null ? d.mi + every - mi : null, leftDays = d && months ? (d.date + months * 30.44 * 864e5 - Date.now()) / 864e5 : null;
      const st = !d ? 'unknown' : (leftMi ?? 1) <= 0 || (leftDays ?? 1) <= 0 ? 'act' : (leftMi ?? 1e9) < 750 || (leftDays ?? 1e9) < 30 ? 'watch' : 'good';
      const log = guard(async () => { const a = h('input', { type: 'number', min: 0, value: mi ? Math.round(mi) : '', inputmode: 'numeric' }), b = h('input', { type: 'date', value: new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10) }), e = h('input', { type: 'number', min: 500, value: every, inputmode: 'numeric' });
        const r = await ask(name, [h('label', {}, 'Mileage when done', a), h('label', {}, 'Date', b), h('label', {}, 'Repeat every (miles)', e)], 'Save', () => ({ mi: a.valueAsNumber, date: Date.parse(b.value + 'T12:00'), every: e.valueAsNumber }));
        if (!r) return; if (!num(r.mi) || !num(r.date) || !(r.every >= 500)) throw new Error('Enter a mileage, a date and an interval of at least 500 miles.');
        pref.set('service', items.map(x => x[0] === id ? [id, name, r.every, months] : x)); await store.put('service', { id: Date.now(), item: id, mi: r.mi, date: r.date }); await reload(); });
      return item(st, name, h('button', { onclick: log, 'aria-label': 'Log ' + name }, 'Log'), !d ? `Every ${every.toLocaleString()} mi${months ? ` or ${months} months` : ''}. Not logged yet.` : st === 'act' ? 'Due now.' : `Due in ${[leftMi != null && Math.round(leftMi).toLocaleString() + ' mi', leftDays != null && Math.round(leftDays / 30.44) + ' months'].filter(Boolean).join(' or ') || every.toLocaleString() + ' mi'}.`);
    });
    const tire = h('input', { type: 'number', min: 20, max: 60, value: pref.get('tire', 36), onchange: e => { const v = e.target.valueAsNumber; if (v >= 20 && v <= 60) { pref.set('tire', v); toast('Saved.'); } } });
    return [h('p', { class: 'hero' }, mi ? Math.round(mi).toLocaleString() + ' mi' : 'Mileage not read yet'), h('div', { class: 'card' }, rows), h('p', { class: 'muted' }, 'Intervals are starting points. Match them to your owner’s manual, which has a shorter schedule for short trips, heat, cold or dust.'),
      h('div', { class: 'card' }, h('label', {}, 'Tire pressure target (psi), from the sticker in the driver’s door frame', tire)),
      h('h2', {}, 'Your data'), h('p', { class: 'muted' }, 'Saved only in this browser. Clearing browser data erases it, so save a backup now and then.'),
      h('div', { class: 'row' }, h('button', { onclick: guard(async () => download(`niro-backup-${Date.now()}.json`, JSON.stringify(await store.backup()))) }, 'Save backup'), h('label', { class: 'file' }, 'Restore backup', h('input', { type: 'file', accept: '.json', onchange: guard(async e => { const f = e.target.files[0]; if (!f) return; let o; try { o = JSON.parse(await f.text()); } catch { throw new Error('That is not a Niro Health backup.'); } await store.restore(o); await reload(); toast('Backup restored.'); }) })), h('button', { disabled: !S.log.length, onclick: () => download('niro-adapter-log.txt', S.log.join('\n')) }, 'Save adapter log')),
      !S.demo && h('div', { class: 'row' }, h('button', { onclick: guard(() => setDemo(true)) }, 'Try the pretend car')),
      h('p', { class: 'muted' }, 'Kia-specific decoding adapted from OBDb (github.com/OBDb), CC BY-SA 4.0.')];
  },
};

function render() {
  $('link').textContent = S.elm ? `${S.name} connected` : 'Not connected'; $('connect').textContent = S.elm ? 'Disconnect' : 'Connect'; $('connect').disabled = !!S.busy;
  $('demo').hidden = !S.demo; $('demo').replaceChildren(h('div', {}, 'Pretend car. None of this is your Niro.', h('button', { onclick: guard(() => setDemo(false)) }, 'Exit')));
  $('tabs').replaceChildren(...Object.keys(VIEW).map(t => h('button', { 'aria-current': t === S.tab && 'page', onclick: () => { S.tab = t; render(); scrollTo(0, 0); } }, t)));
  $('view').replaceChildren(...VIEW[S.tab]().flat(9).filter(Boolean));
}
$('connect').onclick = guard(connect);
addEventListener('pointerdown', () => { S.touching = true; }, true);
for (const e of ['pointerup', 'pointercancel']) addEventListener(e, () => setTimeout(() => { S.touching = false; }, 350), true);
guard(async () => { await reload(); navigator.storage?.persist?.().catch(() => {}); })();
