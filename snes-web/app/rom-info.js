// Lecture de l'en-tête d'une cartouche SNES (titre, puce, région…).
// Même logique que read_header() dans serve.py.

const CHIPS = {
  0x0: "DSP",
  0x1: "Super FX",
  0x2: "OBC1",
  0x3: "SA-1",
  0x4: "S-DD1",
  0x5: "S-RTC",
  0xe: "Super Game Boy / Satellaview",
};
const CUSTOM_CHIPS = { 0x00: "SPC7110", 0x01: "ST010/ST011", 0x02: "ST018", 0x10: "CX4" };
const REGIONS = {
  0x00: "Japon", 0x01: "Amérique du Nord", 0x02: "Europe", 0x03: "Suède",
  0x04: "Finlande", 0x05: "Danemark", 0x06: "France", 0x07: "Pays-Bas",
  0x08: "Espagne", 0x09: "Allemagne", 0x0a: "Italie", 0x0b: "Chine",
  0x0c: "Indonésie", 0x0d: "Corée", 0x0f: "Canada", 0x10: "Brésil", 0x11: "Australie",
};
const PAL = new Set([0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x11]);

export function isArchive(name, bytes) {
  if (/\.(zip|7z)$/i.test(name || "")) return true;
  if (!bytes || bytes.length < 4) return false;
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const sevenZip = bytes[0] === 0x37 && bytes[1] === 0x7a && bytes[2] === 0xbc && bytes[3] === 0xaf;
  return zip || sevenZip;
}

function score(buf, base, expectedMap) {
  if (base + 0x40 > buf.length) return -1;
  let s = 0;
  const checksum = buf[base + 0x1e] | (buf[base + 0x1f] << 8);
  const complement = buf[base + 0x1c] | (buf[base + 0x1d] << 8);
  if ((checksum ^ complement) === 0xffff) s += 4;
  if ((buf[base + 0x15] & 0xef) === expectedMap) s += 2;
  const reset = buf[base + 0x3c] | (buf[base + 0x3d] << 8);
  if (reset >= 0x8000) s += 1;
  let printable = true;
  for (let i = 0; i < 21; i++) {
    const b = buf[base + i];
    if (b < 0x20 || b >= 0x7f) { printable = false; break; }
  }
  if (printable) s += 1;
  return s;
}

/** @param {Uint8Array} bytes contenu brut de la ROM (pas une archive) */
export function parseRom(bytes) {
  if (!bytes || bytes.length < 0x8000) return null;
  const offset = bytes.length % 1024 === 512 ? 512 : 0;
  const buf = bytes.subarray(offset, offset + 0x10000);
  const candidates = [[0x7fc0, 0x20, "LoROM"], [0xffc0, 0x21, "HiROM"]];
  let best = candidates[0];
  let bestScore = score(buf, best[0], best[1]);
  for (const c of candidates.slice(1)) {
    const s = score(buf, c[0], c[1]);
    if (s > bestScore) { best = c; bestScore = s; }
  }
  if (bestScore < 0) return null;
  const base = best[0];

  const romType = buf[base + 0x16];
  let chip = null;
  if ((romType & 0x0f) >= 3) {
    const high = romType >> 4;
    chip = high === 0xf ? (CUSTOM_CHIPS[buf[base - 1]] || "Puce spéciale") : (CHIPS[high] || null);
  }
  let title = "";
  for (let i = 0; i < 21; i++) {
    const b = buf[base + i];
    title += b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : " ";
  }
  const sramCode = buf[base + 0x18];
  const region = buf[base + 0x19];
  return {
    title: title.replace(/\s+/g, " ").trim(),
    mapping: best[2],
    chip,
    superfx: chip === "Super FX",
    battery: [0x02, 0x05, 0x06, 0x0a].includes(romType & 0x0f) || romType === 0x1a,
    sramKB: sramCode > 0 && sramCode < 0x10 ? 1 << sramCode : 0,
    romKB: Math.round((bytes.length - offset) / 1024),
    region: REGIONS[region] || "Inconnue",
    pal: PAL.has(region),
  };
}
