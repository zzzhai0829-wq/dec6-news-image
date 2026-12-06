// main.ts — copies entry.png to $MAKEFUN_OUTPUT_DIR/entry.png
// (default /output) after verifying it is a whole, in-limits PNG:
// correct 8-byte signature, 1024x1024 IHDR, every chunk's CRC-32,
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
      sawIHDR = true;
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
