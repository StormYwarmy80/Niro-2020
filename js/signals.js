// What to ask the car, and how to decode the answer.
// Kia-specific layouts are adapted from OBDb (https://github.com/OBDb/Kia-Niro and
// Hyundai-IONIQ-Hybrid), licensed CC BY-SA 4.0. This file is shared under the same licence.
//
// trust: 'standard' = law-mandated OBD2; 'recorded' = checked against recordings from 2016-2019
// Niros with a ~245 V hybrid pack; 'experimental' = plausible, unproven on a 2020 hybrid.

const s = (id, label, unit, at, len, o = {}) => ({ id, label, unit, at, len, mul: 1, add: 0, ...o });
const pid = (cmd, ...signals) => ({ hdr: '7E0', rx: '7E8', cmds: [cmd], trust: 'standard', signals });
const cells = (cmds, first) => ({ hdr: '7E4', rx: '7EC', cmds, trust: 'recorded', cellsFrom: first, signals: [] });

export const FAST = [
  pid('010C', s('rpm', 'Engine speed', 'rpm', 0, 2, { mul: 1 / 4 })),
  pid('010D', s('speed', 'Speed', 'km/h', 0, 1)),
  pid('0105', s('coolant', 'Coolant', '°C', 0, 1, { add: -40 })),
  pid('0104', s('load', 'Engine load', '%', 0, 1, { mul: 100 / 255 })),
  pid('0142', s('v12', '12 V system', 'V', 0, 2, { mul: 1 / 1000, min: 5, max: 18 })),
  { hdr: '7E4', rx: '7EC', cmds: ['2101', '220101'], trust: 'recorded', signals: [
    s('soc', 'Hybrid battery charge', '%', 4, 1, { mul: .5, min: 1, max: 100 }),
    s('packA', 'Pack current', 'A', 10, 2, { mul: .1, signed: true, min: -400, max: 400 }),
    s('packV', 'Pack voltage', 'V', 12, 2, { mul: .1, min: 100, max: 450 }),
    s('packTMax', 'Hottest battery module', '°C', 14, 1, { signed: true, min: -45, max: 100 }),
    s('packTMin', 'Coolest battery module', '°C', 15, 1, { signed: true, min: -45, max: 100 }),
    s('fan', 'Battery fan level', '', 27, 1, { max: 20 }),
    s('kwhIn', 'Lifetime energy in', 'kWh', 38, 4, { mul: .1, max: 1e6 }),
    s('kwhOut', 'Lifetime energy out', 'kWh', 42, 4, { mul: .1, max: 1e6 }),
    s('hours', 'Battery run time', 'h', 46, 4, { mul: 1 / 3600, max: 1e5 }),
    s('isolation', 'High-voltage insulation', 'kΩ', 57, 2, { min: 1 }),
  ] },
];

export const SLOW = [
  pid('0106', s('stft', 'Short-term fuel trim', '%', 0, 1, { mul: 100 / 128, add: -100 })),
  pid('0107', s('ltft', 'Long-term fuel trim', '%', 0, 1, { mul: 100 / 128, add: -100 })),
  pid('010F', s('intake', 'Intake air', '°C', 0, 1, { add: -40 })),
  pid('0110', s('maf', 'Air flow', 'g/s', 0, 2, { mul: .01 })),
  pid('0115', s('o2', 'Rear oxygen sensor', 'V', 0, 1, { mul: 1 / 200 })),
  pid('012F', s('fuel', 'Fuel level', '%', 0, 1, { mul: 100 / 255 })),
  pid('0131', s('sinceClear', 'Distance since codes cleared', 'km', 0, 2)),
  pid('013C', s('catalyst', 'Catalytic converter', '°C', 0, 2, { mul: .1, add: -40 })),
  pid('0146', s('ambient', 'Outside air', '°C', 0, 1, { add: -40 })),
  pid('01A6', s('odoStd', 'Odometer', 'km', 0, 4, { mul: .1, min: 1, max: 2e6 })),
  { hdr: '7E0', rx: '7E8', cmds: ['22E001'], trust: 'experimental', signals: [
    s('oil', 'Engine oil temperature', '°C', 34, 1, { mul: .75, add: -48, min: -40 })] },
  { hdr: '7E1', rx: '7E9', cmds: ['2201A4'], trust: 'experimental', signals: [
    s('clutch1', 'Clutch 1 temperature', '°C', 29, 2, { mul: 2, add: -40, max: 300 }),
    s('clutch2', 'Clutch 2 temperature', '°C', 31, 2, { mul: 2, add: -40, max: 300 })] },
  cells(['2102', '220102'], 0), cells(['2103', '220103'], 32), cells(['2104', '220104'], 64),
  { hdr: '7A0', rx: '7A8', cmds: ['22C00B'], trust: 'recorded', signals: [
    ['FL', 'Front left', 4], ['FR', 'Front right', 8], ['RR', 'Rear right', 12], ['RL', 'Rear left', 16],
  ].map(([k, n, at]) => s('tire' + k, n + ' tire', 'psi', at, 1, { mul: .2, min: 1 })) },
  { hdr: '7C6', rx: '7CE', cmds: ['22B002'], trust: 'recorded', signals: [
    s('odoKm', 'Odometer', 'km', 6, 3, { min: 1, max: 2e6 }),
    s('odoMi', 'Odometer', 'mi', 9, 3, { min: 1, max: 2e6 })] },
];

export const SIGNALS = Object.fromEntries([...FAST, ...SLOW].flatMap(c => c.signals.map(x => [x.id, { ...x, trust: c.trust }])));

export function decode(sig, d) {
  if (d.length < sig.at + sig.len) return null;
  let v = 0;
  for (let i = 0; i < sig.len; i++) v = v * 256 + d[sig.at + i];
  if (sig.signed && v >= 2 ** (8 * sig.len - 1)) v -= 2 ** (8 * sig.len);
  v = v * sig.mul + sig.add;
  if ((sig.min != null && v < sig.min) || (sig.max != null && v > sig.max)) return null;
  return Math.round(v * 1000) / 1000;
}

/** 32 cells per block. Empty slots read 0 (the hybrid uses 64 of 96). */
export const decodeCells = d => d.slice(4, 36).map(x => (x >= 75 && x <= 225 ? x / 50 : null));

export function decodeCodes(d) { // bytes after 43/47/4A echo: count, then pairs
  const out = [];
  for (let i = 1; i + 1 < d.length && out.length < d[0]; i += 2) {
    if (!d[i] && !d[i + 1]) continue;
    out.push('PCBU'[d[i] >> 6] + ((d[i] >> 4) & 3) + (d[i] & 15).toString(16).toUpperCase() + d[i + 1].toString(16).toUpperCase().padStart(2, '0'));
  }
  return out;
}

const MON_C = ['Catalytic converter', 'Heated catalyst', 'Fuel vapour (EVAP)', 'Secondary air', null, 'Oxygen sensor', 'Oxygen sensor heater', 'EGR / valve timing'];
export function decodeMonitors(d) {
  const [a, b, c, e] = d, list = [];
  ['Misfire', 'Fuel system', 'Components'].forEach((n, i) => { if (b >> i & 1) list.push({ name: n, ready: !(b >> (i + 4) & 1) }); });
  MON_C.forEach((n, i) => { if (n && c >> i & 1) list.push({ name: n, ready: !(e >> i & 1) }); });
  return { mil: !!(a & 128), count: a & 127, list };
}
