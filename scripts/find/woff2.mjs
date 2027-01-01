// Turns a WOFF2 font into the older TrueType format, which a PDF can hold. https://www.w3.org/TR/WOFF2/
import { brotliDecompressSync } from 'node:zlib';

const knownTags =
  'cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG  sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx opbd prop trak Zapf Silf Glat Gloc Feat Sill';
const tagAt = (index) => knownTags.slice(index * 5, index * 5 + 4);

class Reader {
  constructor(bytes) {
    this.bytes = bytes;
    this.at = 0;
  }
  u8() {
    return this.bytes[this.at++];
  }
  u16() {
    return (this.u8() << 8) | this.u8();
  }
  i16() {
    return (this.u16() << 16) >> 16;
  }
  u32() {
    return this.u16() * 65536 + this.u16();
  }
  take(length) {
    return this.bytes.subarray(this.at, (this.at += length));
  }
  base128() {
    let value = 0;
    while (true) {
      const byte = this.u8();
      value = value * 128 + (byte & 127);
      if (!(byte & 128)) return value;
    }
  }
  short255() {
    const code = this.u8();
    if (code === 253) return this.u16();
    if (code === 255) return this.u8() + 253;
    if (code === 254) return this.u8() + 506;
    return code;
  }
}

export function readWoff2(file) {
  const header = new Reader(file);
  header.at = 12;
  const count = header.u16();
  header.at = 20;
  const packedLength = header.u32();
  header.at = 48;
  const entries = [];
  for (let index = 0; index < count; index += 1) {
    const flags = header.u8();
    const tag = (flags & 63) === 63 ? String.fromCharCode(...header.take(4)) : tagAt(flags & 63);
    const version = flags >> 6;
    const isTransformed = tag === 'glyf' || tag === 'loca' ? version === 0 : version !== 0;
    let length = header.base128();
    if (isTransformed) length = header.base128();
    entries.push({ tag, length, isTransformed });
  }
  const data = new Reader(brotliDecompressSync(header.take(packedLength)));
  const tables = {};
  const transformed = new Set();
  for (const { tag, length, isTransformed } of entries) {
    tables[tag] = data.take(length);
    if (isTransformed) transformed.add(tag);
  }
  if (transformed.has('glyf')) Object.assign(tables, rebuildGlyphs(tables));
  if (transformed.has('hmtx')) tables.hmtx = rebuildWidths(tables);
  return tables;
}

const bytes16 = (...values) => values.flatMap((value) => [(value >> 8) & 255, value & 255]);

function rebuildGlyphs({ glyf, head }) {
  const input = new Reader(glyf);
  input.u16();
  const options = input.u16();
  const glyphCount = input.u16();
  input.u16();
  const lengths = Array.from({ length: 7 }, () => input.u32());
  const [contours, points, flags, triplets, composites, boxes, programs] = lengths.map(
    (length) => new Reader(input.take(length)),
  );
  if (options & 1) input.take((glyphCount + 7) >> 3);
  const boxBits = boxes.take(4 * ((glyphCount + 31) >> 5));
  const out = [];
  const offsets = [0];
  let total = 0;
  const xMins = [];
  for (let glyph = 0; glyph < glyphCount; glyph += 1) {
    const contourCount = contours.i16();
    const hasBox = boxBits[glyph >> 3] & (128 >> (glyph & 7));
    let bytes = [];
    if (contourCount !== 0) {
      const box = hasBox ? [boxes.i16(), boxes.i16(), boxes.i16(), boxes.i16()] : null;
      bytes =
        contourCount > 0
          ? simpleGlyph(contourCount, box, points, flags, triplets, programs)
          : compositeGlyph(box, composites, triplets, programs);
      xMins.push(((bytes[2] << 24) >> 16) | bytes[3]);
    } else xMins.push(0);
    while (bytes.length % 4) bytes.push(0);
    out.push(Buffer.from(bytes));
    total += bytes.length;
    offsets.push(total);
  }
  const loca = Buffer.alloc(offsets.length * 4);
  offsets.forEach((offset, index) => loca.writeUInt32BE(offset, index * 4));
  const newHead = Buffer.from(head);
  newHead.writeInt16BE(1, 50); // long offsets
  return { glyf: Buffer.concat(out), loca, head: newHead, xMins };
}

function simpleGlyph(contourCount, box, points, flagStream, triplets, programs) {
  const ends = [];
  let count = 0;
  for (let contour = 0; contour < contourCount; contour += 1) {
    count += points.short255();
    ends.push(count - 1);
  }
  const flags = [];
  const moves = [];
  let x = 0;
  let y = 0;
  let bounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (let point = 0; point < count; point += 1) {
    const flag = flagStream.u8();
    const [dx, dy] = readMove(flag & 127, triplets);
    x += dx;
    y += dy;
    bounds = [
      Math.min(bounds[0], x),
      Math.min(bounds[1], y),
      Math.max(bounds[2], x),
      Math.max(bounds[3], y),
    ];
    flags.push(flag >> 7 ? 0 : 1);
    moves.push([dx, dy]);
  }
  const program = programs.take(triplets.short255());
  // Short forms: 2/4 = one byte, 16/32 = positive or the same as before.
  const encode = (value, short, same, index) => {
    if (value === 0) {
      flags[index] |= same;
      return [];
    }
    if (Math.abs(value) < 256) {
      flags[index] |= short | (value > 0 ? same : 0);
      return [Math.abs(value)];
    }
    return bytes16(value);
  };
  const xs = moves.flatMap(([dx], index) => encode(dx, 2, 16, index));
  const ys = moves.flatMap(([, dy], index) => encode(dy, 4, 32, index));
  return [
    ...bytes16(contourCount, ...(box ?? bounds), ...ends, program.length),
    ...program,
    ...flags,
    ...xs,
    ...ys,
  ];
}

function readMove(flag, input) {
  const signed = (bit, value) => (bit & 1 ? value : -value);
  if (flag < 10) return [0, signed(flag, ((flag & 14) << 7) + input.u8())];
  if (flag < 20) return [signed(flag, (((flag - 10) & 14) << 7) + input.u8()), 0];
  if (flag < 84) {
    const base = flag - 20;
    const byte = input.u8();
    return [
      signed(flag, 1 + (base & 48) + (byte >> 4)),
      signed(flag >> 1, 1 + ((base & 12) << 2) + (byte & 15)),
    ];
  }
  if (flag < 120) {
    const base = flag - 84;
    const first = input.u8();
    return [
      signed(flag, 1 + (Math.floor(base / 12) << 8) + first),
      signed(flag >> 1, 1 + (((base % 12) >> 2) << 8) + input.u8()),
    ];
  }
  if (flag < 124) {
    const first = input.u8();
    const second = input.u8();
    return [
      signed(flag, (first << 4) + (second >> 4)),
      signed(flag >> 1, ((second & 15) << 8) + input.u8()),
    ];
  }
  return [signed(flag, input.u16()), signed(flag >> 1, input.u16())];
}

function compositeGlyph(box, composites, triplets, programs) {
  const parts = [];
  let flags;
  let hasProgram = false;
  do {
    const start = composites.at;
    flags = composites.u16();
    composites.u16();
    composites.take(flags & 1 ? 4 : 2);
    if (flags & 8) composites.take(2);
    else if (flags & 64) composites.take(4);
    else if (flags & 128) composites.take(8);
    if (flags & 256) hasProgram = true;
    parts.push(...composites.bytes.subarray(start, composites.at));
  } while (flags & 32);
  const program = hasProgram ? programs.take(triplets.short255()) : null;
  return [
    ...bytes16(-1, ...box),
    ...parts,
    ...(program ? [...bytes16(program.length), ...program] : []),
  ];
}

function rebuildWidths({ hmtx, hhea, maxp, xMins }) {
  const input = new Reader(hmtx);
  const flags = input.u8();
  const widthCount = hhea.readUInt16BE(34);
  const glyphCount = maxp.readUInt16BE(4);
  const widths = Array.from({ length: widthCount }, () => input.u16());
  const bearings = Array.from({ length: glyphCount }, (_, glyph) => {
    const isMissing = glyph < widthCount ? flags & 1 : flags & 2;
    return isMissing ? xMins[glyph] : input.i16();
  });
  return Buffer.from(
    bearings.flatMap((bearing, glyph) =>
      glyph < widthCount ? bytes16(widths[glyph], bearing) : bytes16(bearing),
    ),
  );
}

/** Only the tables that a PDF needs. */
export function writeTrueType(tables) {
  const tags = ['cvt ', 'fpgm', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp', 'prep'].filter(
    (tag) => tables[tag],
  );
  const header = Buffer.alloc(12 + tags.length * 16);
  const power = Math.floor(Math.log2(tags.length));
  header.writeUInt32BE(0x00010000, 0);
  header.writeUInt16BE(tags.length, 4);
  header.writeUInt16BE(16 << power, 6);
  header.writeUInt16BE(power, 8);
  header.writeUInt16BE((tags.length - (1 << power)) * 16, 10);
  const parts = [header];
  let at = header.length;
  tags.forEach((tag, index) => {
    const data = Buffer.concat([tables[tag], Buffer.alloc((4 - (tables[tag].length % 4)) % 4)]);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum = (sum + data.readUInt32BE(i)) >>> 0;
    header.write(tag, 12 + index * 16, 'latin1');
    header.writeUInt32BE(sum, 16 + index * 16);
    header.writeUInt32BE(at, 20 + index * 16);
    header.writeUInt32BE(tables[tag].length, 24 + index * 16);
    parts.push(data);
    at += data.length;
  });
  return Buffer.concat(parts);
}

/** Which glyph stands for which letter. */
export function readLetters({ cmap }) {
  const letters = new Map();
  const table = new Reader(cmap);
  table.u16();
  const count = table.u16();
  const offsets = Array.from({ length: count }, () => {
    table.u32();
    return table.u32();
  });
  for (const offset of offsets) {
    if (cmap.readUInt16BE(offset) !== 4) continue;
    const segments = cmap.readUInt16BE(offset + 6) / 2;
    const read = (list, index) =>
      cmap.readUInt16BE(offset + 14 + (list * segments + index) * 2 + (list ? 2 : 0));
    for (let segment = 0; segment < segments; segment += 1) {
      const [end, start, delta, range] = [0, 1, 2, 3].map((list) => read(list, segment));
      for (let letter = start; letter <= end && letter < 0xffff; letter += 1) {
        let glyph = letter;
        if (range) {
          const at = offset + 16 + (3 * segments + segment) * 2 + range + (letter - start) * 2;
          glyph = cmap.readUInt16BE(at);
          if (!glyph) continue;
        }
        letters.set(letter, (glyph + delta) & 0xffff);
      }
    }
  }
  return letters;
}
