import { FAST, SLOW, decode, decodeCells, decodeCodes, decodeMonitors } from './signals.js';
import { parseFrames } from './elm.js';

const fatal = e => ['closed', 'bus'].includes(e.kind);

/** Runs groups of requests, remembering which ones this car does not answer. */
export class Reader {
  constructor(elm) { this.elm = elm; this.choice = new Map(); this.misses = new Map(); }

  async #command(c, out) {
    if ((this.misses.get(c) ?? 0) >= 3) return;
    const known = this.choice.get(c);
    for (const cmd of known ? [known] : c.cmds) {
      let d;
      try { d = await this.elm.read(c.hdr, c.rx, cmd); }
      catch (e) { if (fatal(e)) throw e; continue; }
      this.choice.set(c, cmd); this.misses.set(c, 0);
      for (const sig of c.signals) { const v = decode(sig, d); if (v != null) out[sig.id] = v; }
      if (c.cellsFrom != null) decodeCells(d).forEach((v, i) => { if (v != null) (out.cells ??= [])[c.cellsFrom + i] = v; });
      return;
    }
    this.misses.set(c, (this.misses.get(c) ?? 0) + 1);
  }

  async group(cmds, onStep = () => {}) {
    const out = {};
    for (const [i, c] of cmds.entries()) { await this.#command(c, out); onStep(i + 1, cmds.length); }
    if (out.cells) out.cells = Array.from(out.cells, v => v ?? null);
    out.odo = out.odoKm ?? (out.odoMi ? out.odoMi * 1.609344 : out.odoStd);
    if (out.odo == null) delete out.odo;
    return out;
  }

  async codes() {
    const res = { stored: [], pending: [], permanent: [], failed: [] };
    for (const [key, cmd] of [['stored', '03'], ['pending', '07'], ['permanent', '0A']]) {
      const echo = parseInt(cmd, 16) + 0x40;
      const msgs = parseFrames(await this.elm.raw('7DF', null, cmd)).filter(m => m.data[0] === echo);
      if (!msgs.length) res.failed.push(key); // "couldn't read" must never look like "no codes"
      res[key] = [...new Set(msgs.flatMap(m => decodeCodes(m.data.slice(1))))];
    }
    return res;
  }

  async check(onStep = () => {}) {
    const all = [...FAST, ...SLOW], total = all.length + 2;
    const r = await this.group(all, i => onStep(i, total));
    try { r.monitors = decodeMonitors(await this.elm.read('7E0', '7E8', '0101')); } catch (e) { if (fatal(e)) throw e; }
    onStep(total - 1, total);
    r.codes = await this.codes();
    onStep(total, total);
    return r;
  }
}
