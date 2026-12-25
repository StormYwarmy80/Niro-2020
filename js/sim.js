// A pretend OBDLink CX plugged into a pretend Niro. Speaks the same text protocol as the real thing.
const hex = a => a.map(x => (x & 255).toString(16).toUpperCase().padStart(2, '0')).join('');
const be = (v, n) => { v = Math.round(v); if (v < 0) v += 2 ** (8 * n); return Array.from({ length: n }, (_, i) => Math.floor(v / 2 ** (8 * (n - 1 - i))) & 255); };

export function frames(id, data) {
  if (data.length <= 7) return id + hex([data.length, ...data, ...Array(7 - data.length).fill(0xAA)]) + '\r';
  let s = id + hex([0x10 | data.length >> 8, data.length, ...data.slice(0, 6)]) + '\r';
  for (let i = 6, n = 1; i < data.length; i += 7, n++) { const p = data.slice(i, i + 7); while (p.length < 7) p.push(0xAA); s += id + hex([0x20 | n & 15, ...p]) + '\r'; }
  return s;
}

export class SimTransport {
  constructor({ delay = 12 } = {}) { this.delay = delay; this.t0 = Date.now(); this.hdr = '7DF'; this.cleared = false; this.name = 'Simulated Niro'; }
  close() { this.dead = true; }
  async write(text) {
    const cmd = text.trim(); let out;
    if (cmd === '') out = '';
    else if (cmd === 'ATZ') out = '\r\rELM327 v1.4b\r\r';
    else if (cmd.startsWith('AT')) { if (cmd.startsWith('ATSH')) this.hdr = cmd.slice(4); out = 'OK\r'; }
    else out = this.answer(cmd) ?? 'NO DATA\r';
    // Split like BLE does, so reassembly is exercised.
    const s = out + '\r>', send = () => { if (this.dead) return; for (let i = 0; i < s.length; i += 20) this.onData?.(s.slice(i, i + 20)); };
    this.delay ? setTimeout(send, this.delay) : queueMicrotask(send);
  }
  state() {
    const t = (Date.now() - this.t0) / 1000, w = Math.sin(t / 9), speed = Math.max(0, 55 + 45 * w), ev = speed < 25;
    return { speed, rpm: ev ? 0 : 1250 + speed * 14 + 90 * Math.sin(t * 1.7), coolant: Math.min(91, 62 + t / 2), soc: 58 + 6 * Math.sin(t / 40), amps: 14 * Math.cos(t / 9) };
  }
  answer(cmd) {
    if (cmd.startsWith('19')) { // most modules answer; the brake module holds one old code; the airbag module refuses
      const id = (parseInt(this.hdr, 16) + 8).toString(16).toUpperCase();
      if (this.hdr === '7D2') return frames(id, [0x7f, 0x19, 0x11]);
      if (this.hdr === '7D1') return frames(id, [0x59, 2, 9, 0x52, 0x06, 0x00, 8]);
      return ['7E2', '7E3', '7E4', '7C6', '7A0', '7D4'].includes(this.hdr) ? frames(id, [0x59, 2, 9]) : null;
    }
    const c = this.state(), h = this.hdr, b = cmd.match(/../g).map(x => parseInt(x, 16)), echo = [b[0] + 0x40, ...b.slice(1)];
    const say = (id, d) => frames(id, [...echo, ...d]);
    if (h === '7DF') {
      if (cmd === '04') { this.cleared = true; return frames('7E8', [0x44]); }
      if (cmd === '07' && !this.cleared) return say('7E8', [1, 0x04, 0x56]);
      return ['03', '07', '0A'].includes(cmd) ? say('7E8', [0]) + say('7E9', [0]) : null;
    }
    const P = { '0100': [0x9E, 0x3A, 0x80, 0x03], '0120': [0x80, 0x01, 0x80, 0x01], '0140': [0x44, 0, 0, 0], '0101': [0, 7, 0x65, this.cleared ? 0x65 : 0], '010C': be(c.rpm * 4, 2), '010D': [c.speed], '0105': [c.coolant + 40], '0104': [c.rpm ? 95 : 0], '0142': be(14120, 2),
      '0106': [130], '0107': [132], '010F': [62], '0110': be(c.rpm / 120 * 100, 2), '0115': [140, 255], '012F': [158], '0131': be(this.cleared ? 0 : 2210, 2), '013C': be(5600, 2), '0146': [55], '01A6': be(998000, 4) };
    if (h === '7E0') {
      if (P[cmd]) return say('7E8', P[cmd].map(Math.floor));
      if (cmd === '22E001') { const d = Array(40).fill(0); d[34] = 180; return say('7E8', d); }
    }
    if (h === '7E1' && cmd === '2201A4') { const d = Array(36).fill(0); d[30] = 52; d[32] = 49; return say('7E9', d); }
    if (h === '7E4') {
      if (cmd === '2101') { const d = Array(59).fill(0); d.fill(255, 0, 4); const put = (at, a) => a.forEach((x, i) => { d[at + i] = x; });
        put(4, [c.soc * 2]); put(10, be(c.amps * 10, 2)); put(12, be(2440, 2)); put(14, [29, 27, 28, 29]); put(27, [2]); put(38, be(98210, 4)); put(42, be(94060, 4)); put(46, be(6.9e6, 4)); put(57, be(1000, 2));
        return say('7EC', d.map(Math.floor)); }
      const k = ['2102', '2103', '2104'].indexOf(cmd);
      if (k >= 0) return say('7EC', [255, 255, 255, 255, ...Array.from({ length: 32 }, (_, i) => k === 2 ? 0 : k * 32 + i === 40 ? 189 : 191 - (i * 7 % 5 === 0)), 0, 0]);
    }
    if (h === '7A0' && cmd === '22C00B') return say('7A8', [255, 255, 0, 0, 179, 69, 1, 0, 180, 69, 1, 0, 176, 70, 1, 0, 158, 69, 1, 0]);
    if (h === '7C6' && cmd === '22B002') return say('7CE', [0xE0, 0, 0, 0, 255, 0xB4, ...be(99800, 3), 0, 0, 0]);
    return null;
  }
}
