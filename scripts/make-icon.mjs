// Generates the PDF-KC app icon (512x512 PNG) without external dependencies.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'build');
mkdirSync(outDir, { recursive: true });

const SIZE = 512;
const px = Buffer.alloc(SIZE * SIZE * 4);

function set(x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const i = (y * SIZE + x) * 4;
  px[i] = r;
  px[i + 1] = g;
  px[i + 2] = b;
  px[i + 3] = a;
}

function roundedRect(x0, y0, x1, y1, radius, color) {
  for (let y = Math.floor(y0); y <= y1; y++) {
    for (let x = Math.floor(x0); x <= x1; x++) {
      const dx = Math.max(x0 + radius - x, 0, x - (x1 - radius));
      const dy = Math.max(y0 + radius - y, 0, y - (y1 - radius));
      if (dx * dx + dy * dy <= radius * radius) set(x, y, ...color);
    }
  }
}

function rect(x0, y0, x1, y1, color) {
  for (let y = Math.floor(y0); y <= y1; y++) {
    for (let x = Math.floor(x0); x <= x1; x++) set(x, y, ...color);
  }
}

// Background: deep slate rounded square with blue accent bar.
roundedRect(16, 16, 495, 495, 96, [28, 34, 48]);
roundedRect(36, 36, 475, 475, 80, [24, 29, 41]);
// Accent header band.
roundedRect(36, 36, 475, 150, 80, [76, 141, 255]);
rect(36, 110, 475, 150, [76, 141, 255]);

// White page sheet.
roundedRect(150, 110, 362, 420, 22, [246, 248, 252]);
// Folded corner.
for (let i = 0; i < 58; i++) {
  for (let j = 0; j < 58 - i; j++) set(362 - i, 110 + j, 205, 214, 230);
}
// Red "PDF" mark: bold P.
rect(190, 176, 214, 344, [224, 49, 49]);
rect(190, 176, 286, 200, [224, 49, 49]);
rect(262, 176, 286, 280, [224, 49, 49]);
rect(190, 256, 286, 280, [224, 49, 49]);
// Text lines.
rect(304, 320, 336, 338, [154, 163, 178]);
rect(190, 366, 336, 384, [154, 163, 178]);

function crc32(buf) {
  let c;
  const table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
for (let y = 0; y < SIZE; y++) {
  raw[y * (SIZE * 4 + 1)] = 0;
  px.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8;
ihdr[9] = 6;

const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0))
]);

writeFileSync(resolve(outDir, 'icon.png'), png);
console.log('[make-icon] wrote', resolve(outDir, 'icon.png'), png.length, 'bytes');
