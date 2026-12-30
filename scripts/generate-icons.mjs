import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function inRoundedRect(x, y, rx, ry, rw, rh, rad) {
  const cx = Math.min(Math.max(x, rx + rad), rx + rw - rad);
  const cy = Math.min(Math.max(y, ry + rad), ry + rh - rad);
  if (x >= rx && x <= rx + rw && y >= ry && y <= ry + rh) {
    const dx = x - cx;
    const dy = y - cy;
    return dx * dx + dy * dy <= rad * rad;
  }
  return false;
}

function createIconPng(size, maskable = false) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const teal = [15, 118, 110, 255];      // #0F766E
  const tealLight = [20, 184, 166, 255]; // #14B8A6
  const slate = [15, 23, 42, 255];       // #0F172A
  const white = [255, 255, 255, 255];
  const transparent = [0, 0, 0, 0];

  const pad = maskable ? 0.16 : 0.0;
  const inner = 1 - pad * 2;
  const mapCoord = (v) => (v / size - pad) / inner * 512;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      let color = maskable ? teal : transparent;
      const sx = mapCoord(x);
      const sy = mapCoord(y);

      if (maskable || inRoundedRect(sx, sy, 0, 0, 512, 512, 112)) {
        color = teal;
      }
      if (inRoundedRect(sx, sy, 92, 108, 328, 296, 34)) {
        color = white;
        if (inRoundedRect(sx, sy, 132, 156, 52, 200, 14)) {
          color = teal;
        } else if (inRoundedRect(sx, sy, 212, 218, 68, 138, 14)) {
          color = tealLight;
        } else if (inRoundedRect(sx, sy, 308, 156, 72, 200, 14)) {
          color = slate;
          const dx = sx - 344;
          const dy = sy - 204;
          if (dx * dx + dy * dy <= 14 * 14) color = white;
          if (inRoundedRect(sx, sy, 330, 246, 28, 72, 8)) color = white;
        }
      }

      const idx = rowStart + 1 + x * 4;
      raw[idx] = color[0];
      raw[idx + 1] = color[1];
      raw[idx + 2] = color[2];
      raw[idx + 3] = color[3];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = zlib.deflateSync(raw, {level: 9});
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const outDir = path.resolve('public');
fs.mkdirSync(outDir, {recursive: true});
fs.writeFileSync(path.join(outDir, 'pwa-192x192.png'), createIconPng(192, false));
fs.writeFileSync(path.join(outDir, 'pwa-512x512.png'), createIconPng(512, false));
fs.writeFileSync(path.join(outDir, 'pwa-maskable-512x512.png'), createIconPng(512, true));
fs.writeFileSync(path.join(outDir, 'apple-touch-icon.png'), createIconPng(180, true));
console.log('Generated PWA PNG icons in public/.');
