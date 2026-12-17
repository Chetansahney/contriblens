// Draws the magnifying-glass icon as PNGs with no image dependencies.
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// Shape in a 0..1 square: rounded tile, white lens ring, handle, green check-ish dot.
function sample(x, y) {
  const r = 0.2;
  const inTile = (() => {
    const dx = Math.max(r - x, 0, x - (1 - r));
    const dy = Math.max(r - y, 0, y - (1 - r));
    return dx * dx + dy * dy <= r * r;
  })();
  if (!inTile) return null;
  const cx = 0.43, cy = 0.43;
  const d = Math.hypot(x - cx, y - cy);
  if (d >= 0.2 && d <= 0.29) return [255, 255, 255];
  // handle: segment from (0.62,0.62) to (0.82,0.82), width 0.1
  const t = Math.max(0, Math.min(1, ((x - 0.62) + (y - 0.62)) / 0.4));
  const px = 0.62 + 0.2 * t, py = 0.62 + 0.2 * t;
  if (Math.hypot(x - px, y - py) <= 0.065) return [255, 255, 255];
  if (d < 0.2) {
    // bars inside the lens, like a tiny chart
    const bars = [[0.33, 0.5], [0.42, 0.38], [0.51, 0.3]];
    for (const [bx, top] of bars) if (x >= bx && x <= bx + 0.065 && y >= top && y <= 0.56) return [124, 232, 151];
    return [17, 99, 214];
  }
  return [9, 105, 218];
}

mkdirSync(process.argv[2] ?? 'dist/icons', { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const buf = Buffer.alloc(size * size * 4);
  const ss = 4;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let R = 0, G = 0, B = 0, A = 0;
      for (let sy = 0; sy < ss; sy++)
        for (let sx = 0; sx < ss; sx++) {
          const c = sample((x + (sx + 0.5) / ss) / size, (y + (sy + 0.5) / ss) / size);
          if (c) { R += c[0]; G += c[1]; B += c[2]; A++; }
        }
      const i = (y * size + x) * 4;
      if (A) { buf[i] = R / A; buf[i + 1] = G / A; buf[i + 2] = B / A; }
      buf[i + 3] = Math.round((A / (ss * ss)) * 255);
    }
  writeFileSync(`${process.argv[2] ?? 'dist/icons'}/icon${size}.png`, png(size, buf));
}
