import { h } from './dom.js';
const nice = (a, b) => { const r = (b - a) || 1, p = 10 ** Math.floor(Math.log10(r / 3)), st = [1, 2, 5, 10].map(m => m * p).find(s => r / s <= 4); const o = []; for (let v = Math.floor(a / st) * st; v < b + st * .999; v += st) o.push(+v.toFixed(6)); return o; };
const W = 340, H = 150, L = 40, R = 14, T = 10, B = 22;

function frame(title, sub, svg, head, rows) {
  const tip = h('div', { class: 'tip', hidden: true });
  const el = h('figure', { class: 'card chart' }, h('figcaption', {}, h('b', {}, title), sub && h('span', {}, sub)), h('div', { class: 'plot' }, svg, tip),
    h('details', {}, h('summary', {}, 'Show as table'), h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, head.map(x => h('th', {}, x))), rows.map(r => h('tr', {}, r.map(x => h('td', {}, x))))))));
  return { el, tip };
}
function hover(svg, tip, n, xAt, paint, text) {
  const move = e => {
    const b = svg.getBoundingClientRect(), x = (e.clientX - b.left) / b.width * W;
    let k = 0; for (let i = 1; i < n; i++) if (Math.abs(xAt(i) - x) < Math.abs(xAt(k) - x)) k = i;
    paint(k); tip.hidden = false; tip.textContent = text(k);
    const px = xAt(k) / W * b.width; tip.style.left = Math.min(Math.max(px, 70), b.width - 70) + 'px';
  };
  svg.addEventListener('pointermove', move); svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointerleave', () => { tip.hidden = true; paint(-1); });
}
const grid = (ticks, y) => ticks.map(v => [h('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid' }), h('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, v.toLocaleString())]);

/** points: [{t, v}] - one series per chart, never two scales. */
export function lineChart({ title, sub, unit, points, time, digits = 1 }) {
  const step = Math.ceil(points.length / 300), p = points.filter((_, i) => i % step === 0 || i === points.length - 1);
  const vs = p.map(q => q.v), ticks = nice(Math.min(...vs), Math.max(...vs) === Math.min(...vs) ? vs[0] + 1 : Math.max(...vs));
  const lo = ticks[0], hi = ticks.at(-1), t0 = p[0].t, t1 = p.at(-1).t || 1;
  const x = i => t1 === t0 ? (L + W - R) / 2 : L + (p[i].t - t0) / (t1 - t0) * (W - L - R), y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const cross = h('line', { y1: T, y2: H - B, class: 'cross', visibility: 'hidden' }), dot = h('circle', { r: 4.5, class: 'dot', cx: x(p.length - 1), cy: y(p.at(-1).v) });
  const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${title}, latest ${p.at(-1).v.toFixed(digits)} ${unit}` }, grid(ticks, y),
    h('text', { x: L, y: H - 5 }, time(t0)), t1 !== t0 && h('text', { x: W - R, y: H - 5, 'text-anchor': 'end' }, time(t1)), cross, h('path', { d: p.map((q, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(q.v).toFixed(1)).join(''), class: 'series' }), dot);
  const f = frame(title, sub, svg, ['When', unit || 'Value'], p.map(q => [time(q.t), q.v.toFixed(digits)]));
  hover(svg, f.tip, p.length, x, k => { const i = k < 0 ? p.length - 1 : k; cross.setAttribute('visibility', k < 0 ? 'hidden' : 'visible'); cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(p[i].v)); }, k => `${p[k].v.toFixed(digits)} ${unit} · ${time(p[k].t)}`);
  return f.el;
}

/** Each cell's distance from the middle cell, in millivolts. */
export function cellChart(cells, median) {
  const d = cells.map((v, i) => ({ n: i + 1, v })).filter(c => c.v != null).map(c => ({ ...c, mv: Math.round((c.v - median) * 1000) }));
  const ticks = nice(Math.min(-20, ...d.map(c => c.mv)), Math.max(20, ...d.map(c => c.mv))), lo = ticks[0], hi = ticks.at(-1);
  const bw = (W - L - R) / d.length, x = i => L + bw * (i + .5), y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const bars = d.map((c, i) => { const w = Math.max(1.5, bw - 2), a = Math.min(y(0), y(c.mv)), z = Math.abs(y(c.mv) - y(0)); return h('rect', { x: x(i) - w / 2, y: z ? a : y(0) - 1, width: w, height: Math.max(2, z), rx: Math.min(1.5, w / 2), class: 'bar' }); });
  const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Cell voltage differences' }, grid(ticks, y), h('line', { x1: L, x2: W - R, y1: y(0), y2: y(0), class: 'axis' }), bars, h('text', { x: L, y: H - 5 }, 'Cell 1'), h('text', { x: W - R, y: H - 5, 'text-anchor': 'end' }, 'Cell ' + d.at(-1).n));
  const f = frame('Cell balance', `mV above or below the middle cell (${median.toFixed(2)} V)`, svg, ['Cell', 'Volts', 'mV'], d.map(c => [c.n, c.v.toFixed(2), c.mv]));
  hover(svg, f.tip, d.length, x, k => bars.forEach((b, i) => b.classList.toggle('dim', k >= 0 && i !== k)), k => `Cell ${d[k].n}: ${d[k].v.toFixed(2)} V (${d[k].mv > 0 ? '+' : ''}${d[k].mv} mV)`);
  return f.el;
}
