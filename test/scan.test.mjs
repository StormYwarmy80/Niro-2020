import test from 'node:test'; import assert from 'node:assert/strict';
import { Elm } from '../js/elm.js'; import { SimTransport } from '../js/sim.js'; import { fullScan, moduleCodes } from '../js/scan.js'; import { decodeBits } from '../js/bits.js'; import CATALOG from '../js/catalog.js';
test('module codes decode, and old untested entries are skipped', () => assert.deepEqual(moduleCodes([9, 0x1A, 0xA7, 0, 9, 0x52, 6, 0, 8, 0x01, 0x71, 0, 0x50]), [{ code: 'P1AA7-00', active: true }, { code: 'C1206-00', active: false }]));
test('bit decoder: signed, little-endian, bit fields, too short', () => {
  assert.equal(decodeBits({ bix: 0, len: 16, sign: true, div: 10, min: -3276 }, [0xFC, 0x6D]), -91.5); assert.equal(decodeBits({ len: 16, blsb: true }, [1, 2]), 513);
  assert.equal(decodeBits({ bix: 4, len: 4 }, [0xAB]), 11); assert.equal(decodeBits({ bix: 8, len: 8 }, [1]), null);
});
test('catalog holds only reads and nothing diesel or charger related', () => { for (const c of CATALOG) { assert.match(c.c, /^(01|21|22)/); for (const s of c.s) assert.doesNotMatch(s[0], /diesel|turbo|on-board charger/i); } });
test('unproven readings are labelled', () => { const t = k => CATALOG.find(c => c.h + c.c === k).t; assert.equal(t('7E4220101'), 'k'); assert.equal(t('7E02119'), 'g'); });
test('full scan through the simulated adapter', async () => {
  const e = new Elm(new SimTransport({ delay: 0 })); await e.init(); const r = await fullScan(e), m = id => r.modules.find(x => x.id === id);
  assert.ok(m('7E4').readings.length > 60); assert.deepEqual(m('7E4').codes, []); assert.equal(m('7D1').codes[0].code, 'C1206-00');
  assert.equal(m('7D2').codes, null, 'a refusal is not an all-clear'); assert.equal(m('7B3'), undefined);
});
