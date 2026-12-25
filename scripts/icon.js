#!/usr/bin/env node
'use strict';

/**
 * icon.js — pure-Node rasteriser for assets/icon.svg.
 *
 * The icon is four rounded rectangles, so it is rendered with signed-distance
 * functions (analytic coverage anti-aliasing) and encoded as a PNG with zlib.
 * No external tools or dependencies.
 *
 *   node scripts/icon.js [outDir]
 *
 * Writes assets/icon.png (1024px) plus the Tauri icon set under
 * src-tauri/icons/ when src-tauri exists.
 */

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..');

const COLORS = {
  paper: [0xf4, 0xf1, 0xea],
  ink: [0x26, 0x23, 0x1e],
  accent: [0xc8, 0x5a, 0x32],
};

// Shapes in the 1024-unit SVG space: [x, y, w, h, radius, colour]
const SHAPES = [
  [0, 0, 1024, 1024, 224, 'paper'],
  [256, 510, 380, 44, 22, 'ink'],
  [668, 372, 52, 280, 26, 'accent'],
];

function roundedRectDistance(px, py, x, y, w, h, r) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const qx = Math.abs(px - cx) - (w / 2 - r);
  const qy = Math.abs(py - cy) - (h / 2 - r);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - r;
}

/** Renders the icon into an RGBA Uint8Array of size×size. */
function renderIcon(size) {
  const pixels = new Uint8Array(size * size * 4);
  const scale = 1024 / size;
  const halfPixel = scale / 2;

  for (let y = 0; y < size; y += 1) {
    const py = (y + 0.5) * scale;
    for (let x = 0; x < size; x += 1) {
      const px = (x + 0.5) * scale;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (const [sx, sy, sw, sh, sr, colour] of SHAPES) {
        const d = roundedRectDistance(px, py, sx, sy, sw, sh, sr);
        const coverage = Math.min(1, Math.max(0, 0.5 - d / (2 * halfPixel)));
        if (coverage <= 0) continue;
        const [cr, cg, cb] = COLORS[colour];
        const outA = coverage + a * (1 - coverage);
        r = (cr * coverage + r * a * (1 - coverage)) / outA;
        g = (cg * coverage + g * a * (1 - coverage)) / outA;
        b = (cb * coverage + b * a * (1 - coverage)) / outA;
        a = outA;
      }
      const i = (y * size + x) * 4;
      pixels[i] = Math.round(r);
      pixels[i + 1] = Math.round(g);
      pixels[i + 2] = Math.round(b);
      pixels[i + 3] = Math.round(a * 255);
    }
  }
  return pixels;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(size, rgba) {
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (stride + 1)] = 0; // filter: none
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function writeIcon(file, size) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, encodePng(size, renderIcon(size)));
}

/** Tauri v2 icon set (see src-tauri/tauri.conf.json bundle.icon). */
const TAURI_ICONS = [
  ['32x32.png', 32],
  ['128x128.png', 128],
  ['128x128@2x.png', 256],
  ['icon.png', 512],
  ['Square30x30Logo.png', 30],
  ['Square44x44Logo.png', 44],
  ['Square71x71Logo.png', 71],
  ['Square89x89Logo.png', 89],
  ['Square107x107Logo.png', 107],
  ['Square142x142Logo.png', 142],
  ['Square150x150Logo.png', 150],
  ['Square284x284Logo.png', 284],
  ['Square310x310Logo.png', 310],
  ['StoreLogo.png', 50],
];

function main() {
  const args = process.argv.slice(2);
  const outDir = args[0] ? path.resolve(args[0]) : path.join(ROOT, 'assets');
  writeIcon(path.join(outDir, 'icon.png'), 1024);
  console.log(`wrote ${path.relative(ROOT, path.join(outDir, 'icon.png'))}`);

  const tauriDir = path.join(ROOT, 'src-tauri');
  if (!args[0] && fs.existsSync(tauriDir)) {
    for (const [name, size] of TAURI_ICONS) {
      writeIcon(path.join(tauriDir, 'icons', name), size);
    }
    // Windows .ico: PNG-compressed entries (Vista+), plus macOS .icns below.
    writeIco(path.join(tauriDir, 'icons', 'icon.ico'), [16, 32, 48, 64, 128, 256]);
    writeIcns(path.join(tauriDir, 'icons', 'icon.icns'), [
      ['icp4', 16],
      ['icp5', 32],
      ['icp6', 64],
      ['ic07', 128],
      ['ic08', 256],
      ['ic09', 512],
      ['ic10', 1024],
    ]);
    console.log(`wrote ${TAURI_ICONS.length + 2} files under src-tauri/icons`);
  }
}

function writeIco(file, sizes) {
  const images = sizes.map((size) => encodePng(size, renderIcon(size)));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  const entries = [];
  let offset = 6 + 16 * sizes.length;
  sizes.forEach((size, i) => {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(images[i].length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += images[i].length;
    entries.push(entry);
  });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([header, ...entries, ...images]));
}

function writeIcns(file, entries) {
  const chunks = entries.map(([type, size]) => {
    const png = encodePng(size, renderIcon(size));
    const head = Buffer.alloc(8);
    head.write(type, 0, 'ascii');
    head.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([head, png]);
  });
  const body = Buffer.concat(chunks);
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'ascii');
  head.writeUInt32BE(body.length + 8, 4);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([head, body]));
}

if (require.main === module) main();

module.exports = { renderIcon, encodePng };
