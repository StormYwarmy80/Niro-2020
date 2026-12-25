// Full scan: every known request to every module, plus each module's own fault codes. Read requests only.
import CATALOG from './catalog.js';
import { decodeBits } from './bits.js';

const NAMES = { 770: 'Body electronics', '7A0': 'Body and tire sensors', '7B3': 'Climate control', '7C6': 'Dashboard', '7D0': 'Driver assistance', '7D1': 'Brakes and stability', '7D2': 'Airbags', '7D4': 'Power steering',
  '7E0': 'Engine', '7E1': 'Transmission', '7E2': 'Hybrid control', '7E3': 'Motor control', '7E4': 'Hybrid battery', '7E5': 'Power converter', '7E6': 'Vehicle control', '7E7': 'Wheel speed' };
const f = v => v * 9 / 5 + 32;
export const UNITS = { celsius: ['°F', f], fahrenheit: ['°F', v => v], kilometers: ['mi', v => v * .621371], kilometersPerHour: ['mph', v => v * .621371], milesPerHour: ['mph', v => v], miles: ['mi', v => v], volts: ['V', v => v], amps: ['A', v => v], milliamps: ['mA', v => v],
  percent: ['%', v => v], scalar: ['', v => v], unknown: ['', v => v], hex: ['', v => v.toString(16).toUpperCase()], offon: ['', v => (v ? 'On' : 'Off')], noyes: ['', v => (v ? 'Yes' : 'No')], yesno: ['', v => (v ? 'No' : 'Yes')], kilowatts: ['kW', v => v], kilowattHours: ['kWh', v => v], ampereHours: ['Ah', v => v],
  kilopascal: ['kPa', v => v], bars: ['bar', v => v], degrees: ['°', v => v], newtonMeters: ['Nm', v => v], milliseconds: ['ms', v => v], seconds: ['s', v => v], minutes: ['min', v => v], hours: ['h', v => v], liters: ['L', v => v], litersPerHour: ['L/h', v => v], gramsPerSecond: ['g/s', v => v], kiloohms: ['kΩ', v => v], hertz: ['Hz', v => v], millimeters: ['mm', v => v], watts: ['W', v => v] };

/** Payload after 59 02: availability mask, then 4 bytes per code (3 code + status). */
export function moduleCodes(d) {
  const out = [];
  for (let i = 1; i + 3 < d.length; i += 4) {
    const [a, b, c, st] = d.slice(i, i + 4);
    if (!(a | b | c) || !(st & 9)) continue; // bit 0 = failing now, bit 3 = confirmed
    const hx = v => v.toString(16).toUpperCase().padStart(2, '0');
    out.push({ code: 'PCBU'[a >> 6] + ((a >> 4) & 3) + (a & 15).toString(16).toUpperCase() + hx(b) + '-' + hx(c), active: !!(st & 1) });
  }
  return out;
}

async function supportedPids(elm) {
  const ok = new Set();
  for (let base = 0; base < 0xE0; base += 0x20) {
    let d; try { d = await elm.read('7E0', '7E8', '01' + base.toString(16).toUpperCase().padStart(2, '0')); } catch (e) { if (['closed', 'bus'].includes(e.kind)) throw e; break; }
    for (let i = 0; i < 32; i++) if (d[i >> 3] >> (7 - (i & 7)) & 1) ok.add('01' + (base + i + 1).toString(16).toUpperCase().padStart(2, '0'));
    if (!(d[3] & 1)) break;
  }
  return ok;
}

export async function fullScan(elm, onStep = () => {}) {
  const pids = await supportedPids(elm);
  const todo = CATALOG.filter(c => !c.c.startsWith('01') || pids.has(c.c));
  const heads = [...new Set([...Object.keys(NAMES), ...todo.map(c => c.h)])].sort();
  const total = todo.length + heads.length, modules = [];
  let n = 0, asked = 0, answered = 0;
  for (const h of heads) {
    const mine = todo.filter(c => c.h === h), rx = mine[0]?.x ?? (parseInt(h, 16) + 8).toString(16).toUpperCase();
    const m = { id: h, name: NAMES[h] ?? 'Module ' + h, codes: null, readings: [], raw: {} };
    let alive = false, silent = 0;
    const ask = async cmd => {
      asked++; onStep(++n, total);
      try { const d = await elm.read(h, rx, cmd); alive = true; answered++; m.raw[cmd] = d.map(x => x.toString(16).padStart(2, '0')).join(''); return d; }
      catch (e) { if (['closed', 'bus'].includes(e.kind)) throw e; if (e.kind === 'refused') alive = true; else silent++; return null; }
    };
    const dt = await ask('190209');
    if (dt) m.codes = moduleCodes(dt);
    for (const c of mine) {
      if (!alive && silent >= 4) { n++; continue; } // nobody home at this address
      const d = await ask(c.c);
      if (d) for (const [name, unit, fmt] of c.s) { const v = decodeBits(fmt, d); if (v != null) m.readings.push([name, v, unit, c.t]); }
    }
    if (alive) modules.push(m);
  }
  onStep(total, total);
  return { asked, answered, modules };
}
