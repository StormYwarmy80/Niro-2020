import test from 'node:test'; import assert from 'node:assert/strict';
import { parseFrames, extract, Elm } from '../js/elm.js';
import { SIGNALS, decode, decodeCells, decodeCodes, decodeMonitors } from '../js/signals.js';
import { assess } from '../js/health.js'; import { importCsv } from '../js/csv.js';
import { SimTransport } from '../js/sim.js'; import { Reader } from '../js/reader.js';

// Real recordings, from OBDb/Kia-Niro tests (CC BY-SA 4.0)
const PACK_2016 = '7EC103D6101FFFFFFFF\r7EC21800D6A106803FC\r7EC226D09E40E0D0D0E\r7EC233C30100009C603\r7EC24C52001218E0004\r7EC25FE790004FCE100\r7EC26012A0E00011D1C\r7EC2700A14D0E6D00FF\r7EC280638000003E800\r>';
const CELLS_2019 = '7EC10266102FFFFFFFF\r7EC21AAAAAAAAAAAAAA\r7EC22AAAAAAAAAAAAAA\r7EC23AAABAAAAAAAAAA\r7EC24AAAAAAAAAAAAAA\r7EC25AAAAAAAA000000\r>';
const EMPTY_2019 = '7EC10266104FFFFFFFF\r7EC2100000000000000\r7EC2200000000000000\r7EC2300000000000000\r7EC2400000000000000\r7EC2500000000000000\r>';
const TIRES_2019 = '7A8101762C00BFFFF00\r7A82100934501009445\r7A82201009445010093\r7A823470100AAAAAAAA\r>';
const val = (id, d) => decode(SIGNALS[id], d);

test('hybrid pack recording decodes to the published values', () => {
  const d = extract(PACK_2016, '2101', '7EC');
  assert.deepEqual(['soc', 'packA', 'packV', 'packTMax', 'packTMin', 'fan', 'kwhIn', 'kwhOut', 'isolation'].map(k => val(k, d)),
    [64, -91.5, 253.2, 14, 13, 1, 7630.2, 7298.8, 1000]);
  assert.ok(Math.abs(val('hours', d) - 2936.395) < .01);
});
test('cells: 32 real, empty block ignored', () => {
  const c = decodeCells(extract(CELLS_2019, '2102', '7EC'));
  assert.equal(c.length, 32); assert.equal(c[0], 3.4); assert.equal(c[15], 3.42);
  assert.ok(decodeCells(extract(EMPTY_2019, '2104', '7EC')).every(v => v === null));
});
test('tires', () => { const d = extract(TIRES_2019, '22C00B', '7A8'); assert.deepEqual(['tireFL', 'tireFR', 'tireRR', 'tireRL'].map(k => val(k, d)), [29.4, 29.6, 29.6, 29.4]); });
test('a lost frame yields no data, not wrong data', () => assert.throws(() => extract(PACK_2016.replace(/7EC23\w+\r/, ''), '2101', '7EC')));
test('replies from other modules are not mixed in', () => assert.equal(parseFrames('7EB10146101FF010000\r' + PACK_2016 + '7EB216000601D60A034\r').length, 1));
test('codes and monitors', () => {
  assert.deepEqual(decodeCodes([2, 0x01, 0x71, 0x1a, 0xa7]), ['P0171', 'P1AA7']); assert.deepEqual(decodeCodes([0]), []);
  const m = decodeMonitors([0x82, 0x07, 0x65, 0x04]); assert.equal(m.mil, true); assert.equal(m.count, 2); assert.equal(m.list.find(x => x.name.includes('EVAP')).ready, false);
});
test('only read requests can be sent', async () => {
  const sent = [], t = { write: async s => { sent.push(s); t.onData('OK\r>'); } }, e = new Elm(t);
  for (const c of ['04', '1003', '2E0101FF', '2F0101', '310101', '14FFFFFF', '3E00', '1101']) await assert.rejects(e.raw('7E0', '7E8', c), { kind: 'blocked' });
  assert.equal(sent.length, 0);
});
test('unread codes are not an all-clear', () => assert.equal(assess({ codes: { stored: [], pending: [], permanent: [], failed: ['stored'] } })[0].status, 'unknown'));
test('missing readings are unknown, never good', () => assert.ok(assess({}).every(c => c.status === 'unknown')));
test('csv: converts units, handles quotes', () => {
  const r = importCsv('Time (sec),"Engine coolant temperature (°F)",Vehicle speed (mph),"Odd, thing"\n0,212,60,1\n1.5,,30,2\n', 1000);
  assert.deepEqual(r.samples[0], { t: 1000, coolant: 100, speed: 96.561 }); assert.deepEqual(r.samples[1], { t: 2500, speed: 48.28 }); assert.deepEqual(r.ignored, ['Odd, thing']);
});
test('csv: rejects unrelated files', () => assert.throws(() => importCsv('a,b\n1,2')));
test('full check through the simulated adapter', async () => {
  const e = new Elm(new SimTransport({ delay: 0 })); await e.init();
  const r = await new Reader(e).check();
  assert.equal(r.cells.filter(v => v != null).length, 64); assert.ok(r.packV > 200 && r.packV < 280); assert.ok(r.odo > 0); assert.ok(r.tireRL > 20);
  assert.deepEqual(r.codes.failed, []); assert.ok(assess(r).every(c => c.status !== 'unknown'), JSON.stringify(assess(r).filter(c => c.status === 'unknown')));
  assert.equal(await e.clearCodes(), true);
});
test('unplugging mid-read surfaces as closed', async () => {
  const t = new SimTransport({ delay: 0 }), e = new Elm(t); await e.init();
  t.write = async () => t.onClose(); await assert.rejects(new Reader(e).check(), { kind: 'closed' });
});
