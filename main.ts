// main.ts — copies entry.png to $MAKEFUN_OUTPUT_DIR/entry.png
// (default /output) after verifying it is a whole, in-limits PNG:
// correct 8-byte signature, 1024x1024 IHDR (8-bit truecolor),
// at least one non-empty IDAT chunk, every chunk's CRC-32,
// IEND present as the last chunk, no trailing bytes, <= 1 MiB.
// Node 22, standard library only. Exits 1 on any failed check.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_BYTES = 1048576;

// CRC-32 (IEEE 802.3) table, built once.
const CRC_TABLE: number[] = (() => {
  const table: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table.push(c >>> 0);
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function fail(msg: string): never {
  console.error(`main.ts: ${msg}`);
  process.exit(1);
}

function main(): void {
  const here = dirname(fileURLToPath(import.meta.url));
  const src = join(here, "entry.png");
  let png: Buffer;
  try {
    png = readFileSync(src);
  } catch {
    fail(`cannot read ${src}`);
  }
  if (png!.length > MAX_BYTES) fail(`entry.png is ${png!.length} bytes, over 1 MiB`);
  if (png!.length < 8 || !png!.subarray(0, 8).equals(PNG_SIG)) {
    fail("entry.png does not start with the PNG signature");
  }

  // Walk every chunk: [length BE][type 4][data][CRC BE].
  let off = 8;
  let sawIHDR = false;
  let sawIDAT = false;
  let sawIEND = false;
  let width = 0;
  let height = 0;
  while (off < png!.length) {
    if (off + 8 > png!.length) fail("truncated chunk header");
    const len = png!.readUInt32BE(off);
    const type = png!.subarray(off + 4, off + 8).toString("ascii");
    const dataStart = off + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > png!.length) fail(`truncated inside its ${type} chunk`);
    const storedCrc = png!.readUInt32BE(dataEnd);
    const actualCrc = crc32(Buffer.concat([png!.subarray(off + 4, off + 8), png!.subarray(dataStart, dataEnd)]));
    if (storedCrc !== actualCrc) fail(`bad CRC in ${type} chunk`);
    if (!sawIHDR) {
      if (type !== "IHDR") fail("first chunk is not IHDR");
      width = png!.readUInt32BE(dataStart);
      height = png!.readUInt32BE(dataStart + 4);
      const bitDepth = png![dataStart + 8];
      const colorType = png![dataStart + 9];
      const compression = png![dataStart + 10];
      const filter = png![dataStart + 11];
      const interlace = png![dataStart + 12];
      if (bitDepth !== 8) fail(`bit depth is ${bitDepth}, expected 8`);
      if (colorType !== 2 && colorType !== 6) fail(`color type is ${colorType}, expected 2 or 6`);
      if (compression !== 0 || filter !== 0) fail("compression/filter method is not 0");
      if (interlace !== 0 && interlace !== 1) fail(`interlace method is ${interlace}, expected 0 or 1`);
      sawIHDR = true;
    }
    if (type === "IDAT") {
      if (len === 0) fail("empty IDAT chunk");
      sawIDAT = true;
    }
    if (type === "IEND") {
      if (len !== 0) fail("IEND chunk is not empty");
      sawIEND = true;
      off = dataEnd + 4;
      break;
    }
    off = dataEnd + 4;
  }
  if (!sawIHDR) fail("no IHDR chunk");
  if (!sawIDAT) fail("no IDAT chunk: image has no pixel data");
  if (!sawIEND) fail("no IEND chunk");
  if (off !== png!.length) fail("bytes after the IEND chunk");
  if (width > 1024 || height > 1024) fail(`image is ${width}x${height}, over 1024x1024`);
  if (width !== 1024 || height !== 1024) fail(`image is ${width}x${height}, expected 1024x1024`);

  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "entry.png"), png!);
  console.log(`main.ts: wrote ${png!.length} bytes to ${join(outDir, "entry.png")} (${width}x${height})`);
}

main();
