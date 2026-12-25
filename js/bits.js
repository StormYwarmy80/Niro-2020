// Decodes one OBDb signal ({ bix, len, sign, blsb, mul, div, add, min, max, nullmin, nullmax, map }) from the bytes after the echo.
export function decodeBits(f, d) {
  const at = f.bix ?? 0, len = f.len;
  if (at + len > d.length * 8) return null;
  let v = 0;
  if (f.blsb && at % 8 === 0 && len % 8 === 0) for (let i = len / 8 - 1; i >= 0; i--) v = v * 256 + d[at / 8 + i];
  else for (let i = at; i < at + len; i++) v = v * 2 + (d[i >> 3] >> (7 - (i & 7)) & 1);
  if (f.map) return f.map[v]?.value ?? f.map[v] ?? null;
  if (f.sign && v >= 2 ** (len - 1)) v -= 2 ** len;
  v = v * (f.mul ?? 1) / (f.div ?? 1) + (f.add ?? 0);
  if (f.nullmin != null && v <= f.nullmin) return null;
  if (f.nullmax != null && v >= f.nullmax) return null;
  if (f.max != null) v = Math.min(v, f.max);
  v = Math.max(v, f.min ?? 0); // OBDb: a missing min means 0
  return Math.round(v * 1e5) / 1e5;
}
