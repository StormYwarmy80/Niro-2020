// Turns one set of readings into plain-English checks. Limits are rules of thumb, not Kia specs.
export const C2F = c => c * 9 / 5 + 32;
const T = c => Math.round(C2F(c)) + ' °F';

export function cellStats(cells) {
  const v = (cells ?? []).map((x, i) => ({ v: x, n: i + 1 })).filter(c => c.v != null);
  if (v.length < 8) return null;
  const s = [...v].sort((a, b) => a.v - b.v);
  return { count: v.length, min: s[0], max: s.at(-1), median: s[s.length >> 1].v, spread: Math.round((s.at(-1).v - s[0].v) * 1000) };
}

/** status: good | watch | act | unknown */
export function assess(r, { tireTarget = 36 } = {}) {
  const out = [], add = (id, title, status, value, note) => out.push({ id, title, status, value, note });

  const c = r.codes;
  if (!c) add('codes', 'Trouble codes', 'unknown', 'Not read', 'Run a health check to read codes.');
  else {
    const n = new Set([...c.stored, ...c.permanent]).size, lamp = r.monitors?.mil;
    if (n || lamp) add('codes', 'Trouble codes', 'act', n ? `${n} confirmed` : 'Warning light on', 'See the Codes tab. A flashing engine light means stop driving when safe.');
    else if (c.pending.length) add('codes', 'Trouble codes', 'watch', `${c.pending.length} pending`, 'Seen once, not confirmed. It may clear by itself; check again in a few days.');
    else if (c.failed?.includes('stored')) add('codes', 'Trouble codes', 'unknown', 'Could not read', 'The car did not answer the code request, so this is not an all-clear.');
    else add('codes', 'Trouble codes', 'good', 'None', 'No engine or emissions codes. Airbag, brake and some hybrid codes need a dealer-level scan.');
  }

  const cs = cellStats(r.cells);
  if (!cs) add('cells', 'Hybrid battery balance', 'unknown', 'No reading', 'The car did not share cell voltages.');
  else {
    const busy = r.packA != null && Math.abs(r.packA) > 20;
    const st = cs.spread <= 60 ? 'good' : busy ? 'watch' : cs.spread <= 120 ? 'watch' : 'act';
    add('cells', 'Hybrid battery balance', st, `${cs.spread} mV`, busy && st !== 'good'
      ? 'Measured while the battery was working hard, which widens the gap. Re-check while parked.'
      : `Gap between the strongest and weakest of ${cs.count} cells. A gap that keeps growing is the early sign of a tired pack.`);
  }

  if (r.packTMax == null) add('packT', 'Hybrid battery temperature', 'unknown', 'No reading', '');
  else add('packT', 'Hybrid battery temperature', r.packTMax < 45 ? 'good' : r.packTMax < 55 ? 'watch' : 'act', T(r.packTMax),
    r.packTMax < 45 ? 'Heat is what ages the pack fastest. This is fine.' : 'Running hot. Check that the battery air intake by the rear seat is not blocked.');

  if (r.isolation != null) add('iso', 'High-voltage insulation', r.isolation >= 300 ? 'good' : r.isolation >= 120 ? 'watch' : 'act', `${r.isolation} kΩ`,
    r.isolation >= 300 ? 'No sign of high-voltage leakage.' : 'Lower than expected. Have a hybrid-certified shop check it; do not touch orange cables.');

  if (r.v12 == null) add('v12', '12 V system', 'unknown', 'No reading', '');
  else add('v12', '12 V system', r.v12 > 15.2 ? 'act' : r.v12 >= 12.8 ? 'good' : r.v12 >= 12 ? 'watch' : 'act', r.v12.toFixed(1) + ' V',
    r.v12 > 15.2 ? 'Higher than expected. Have the charging system checked.' : r.v12 >= 12.8 ? 'Charging normally.' : 'Low if the car is in READY. If it is only in accessory mode, start it and re-check.');

  if (r.coolant == null) add('coolant', 'Engine temperature', 'unknown', 'No reading', '');
  else add('coolant', 'Engine temperature', r.coolant <= 105 ? 'good' : r.coolant <= 112 ? 'watch' : 'act', T(r.coolant),
    r.coolant > 112 ? 'Overheating. Stop when safe and let it cool.' : r.coolant > 105 ? 'Warmer than usual.' : r.coolant < 70 ? 'Not warmed up yet, so this only rules out overheating.' : 'Normal.');

  if (r.ltft == null) add('trim', 'Fuel mixture', 'unknown', 'No reading', 'Needs the engine running.');
  else { const a = Math.abs(r.ltft); add('trim', 'Fuel mixture', a <= 10 ? 'good' : a <= 20 ? 'watch' : 'act', (r.ltft > 0 ? '+' : '') + r.ltft.toFixed(1) + ' %',
    a <= 10 ? 'The engine needs little correction.' : r.ltft > 0 ? 'Adding extra fuel: possible air leak or weak fuel supply.' : 'Removing fuel: possible leaking injector or sensor fault.'); }

  const t = [['front left', r.tireFL], ['front right', r.tireFR], ['rear left', r.tireRL], ['rear right', r.tireRR]].filter(x => x[1] != null);
  if (!t.length) add('tires', 'Tire pressure', 'unknown', 'No reading', 'Sensors may sleep until the car has been driven.');
  else {
    const lo = t.reduce((a, b) => (b[1] < a[1] ? b : a)), k = lo[1] / tireTarget;
    add('tires', 'Tire pressure', k >= .92 ? 'good' : k >= .75 ? 'watch' : 'act', `${lo[1].toFixed(0)} psi low`,
      k >= .92 ? `All close to your ${tireTarget} psi target.` : `The ${lo[0]} is under your ${tireTarget} psi target. Inflate it cold.`);
    out.at(-1).value = `${lo[1].toFixed(0)} psi lowest`;
  }
  return out;
}
