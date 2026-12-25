// Talks to an ELM327-compatible adapter (OBDLink CX) over any text transport.
// Transport contract: { write(string): Promise, onData: fn(string), onClose: fn(), close() }

// Read-only by design. Mode 04 (clear codes) is the single exception and needs clearCodes().
const READ_SERVICES = new Set(['01', '02', '03', '07', '09', '0A', '19', '21', '22']);

export class ObdError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}

/** Reassemble CAN frames (headers on, spaces off) into [{ id, data:number[] }]. */
export function parseFrames(text) {
  const open = new Map(), out = [];
  for (const raw of text.split(/[\r\n>]+/)) {
    const line = raw.replace(/\s/g, '').toUpperCase();
    if (!/^7[0-9A-F]{2}([0-9A-F]{2}){1,8}$/.test(line)) continue;
    const id = line.slice(0, 3);
    const b = line.slice(3).match(/../g).map(x => parseInt(x, 16));
    const type = b[0] >> 4;
    if (type === 0) {
      const len = b[0] & 15;
      if (len && b.length > len) out.push({ id, data: b.slice(1, 1 + len) });
    } else if (type === 1) {
      open.set(id, { len: ((b[0] & 15) << 8) | b[1], data: b.slice(2), next: 1 });
    } else if (type === 2) {
      const m = open.get(id);
      if (!m) continue;
      if ((b[0] & 15) !== m.next) { open.delete(id); continue; } // lost a frame: never guess
      m.data.push(...b.slice(1));
      m.next = (m.next + 1) & 15;
      if (m.data.length >= m.len) { out.push({ id, data: m.data.slice(0, m.len) }); open.delete(id); }
    }
  }
  return out;
}

/** Data bytes after the service/PID echo, or throws ObdError. */
export function extract(text, cmd, rx) {
  const want = cmd.match(/../g).map(x => parseInt(x, 16));
  want[0] += 0x40;
  if (cmd.startsWith('19')) want.length = 2; // fault-code replies do not echo the status mask
  let refused = false;
  for (const m of parseFrames(text)) {
    if (rx && m.id !== rx) continue;
    if (want.every((v, i) => m.data[i] === v)) return m.data.slice(want.length);
    if (m.data[0] === 0x7f && m.data[2] !== 0x78) refused = true;
  }
  if (refused) throw new ObdError('refused', 'The car refused this request');
  if (/UNABLE TO CONNECT|CAN ERROR|BUS/.test(text)) throw new ObdError('bus', 'No answer from the car. Is it switched on (READY)?');
  throw new ObdError('nodata', 'No data');
}

export class Elm {
  constructor(transport, log = () => {}) {
    this.t = transport; this.log = log; this.buf = ''; this.waiter = null;
    this.queue = Promise.resolve(); this.target = null; this.closed = false;
    transport.onData = s => {
      this.buf += s.replace(/\0/g, '');
      if (this.waiter && this.buf.includes('>')) { const w = this.waiter; this.waiter = null; const r = this.buf; this.buf = ''; w.ok(r); }
    };
    transport.onClose = () => {
      this.closed = true;
      if (this.waiter) { const w = this.waiter; this.waiter = null; w.fail(new ObdError('closed', 'Adapter disconnected')); }
      this.onClose?.();
    };
  }

  #exchange(text, ms) {
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(new ObdError('closed', 'Adapter disconnected'));
      const timer = setTimeout(() => { this.waiter = null; reject(new ObdError('timeout', 'Adapter timed out')); }, ms);
      this.buf = '';
      this.waiter = { ok: r => { clearTimeout(timer); resolve(r); }, fail: e => { clearTimeout(timer); reject(e); } };
      Promise.resolve(this.t.write(text)).catch(e => { clearTimeout(timer); this.waiter = null; reject(new ObdError('closed', e.message)); });
    });
  }

  #send(cmd, ms = 4000) {
    const run = this.queue.then(async () => {
      try {
        const r = await this.#exchange(cmd + '\r', ms);
        this.log(cmd, r); return r;
      } catch (e) {
        this.log(cmd, '!! ' + e.message);
        // A late reply would be mistaken for the next command's answer, so get back to a clean prompt.
        if (e.kind === 'timeout') {
          this.target = null;
          try { await this.#exchange('\r', 1500); } catch { this.closed = true; this.t.close?.(); throw new ObdError('closed', 'Adapter stopped responding'); }
        }
        throw e;
      }
    });
    this.queue = run.catch(() => {});
    return run;
  }

  async init() {
    await this.#send('ATZ', 6000);
    for (const c of ['ATE0', 'ATL0', 'ATS0', 'ATH1', 'ATCAF1', 'ATSP6', 'ATAT1']) {
      const r = await this.#send(c);
      if (!/OK/.test(r)) throw new ObdError('adapter', `Adapter did not accept ${c}`);
    }
    this.target = null;
  }

  async #aim(hdr, rx) {
    if (this.target === hdr) return;
    this.target = null;
    const cmds = rx
      ? [`ATSH${hdr}`, `ATCRA${rx}`, `ATFCSH${hdr}`, 'ATFCSD300000', 'ATFCSM1']
      : [`ATSH${hdr}`, 'ATAR', 'ATFCSM0'];
    for (const c of cmds) if (!/OK/.test(await this.#send(c))) throw new ObdError('adapter', `Adapter did not accept ${c}`);
    this.target = hdr;
  }

  async read(hdr, rx, cmd) { return extract(await this.raw(hdr, rx, cmd), cmd, rx); }

  async raw(hdr, rx, cmd) {
    if (!READ_SERVICES.has(cmd.slice(0, 2))) throw new ObdError('blocked', `Blocked non-read request ${cmd}`);
    await this.#aim(hdr, rx);
    return this.#send(cmd);
  }

  async clearCodes() { await this.#aim('7DF'); return parseFrames(await this.#send('04')).some(m => m.data[0] === 0x44); }
  close() { this.closed = true; this.t.close?.(); }
}
