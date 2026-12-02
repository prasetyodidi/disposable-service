// Generates exif-gps-sample.jpg: a small valid JPEG with an APP1 EXIF segment
// (Make, Model, Orientation 6, GPS IFD). Run: node make-exif-fixture.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// ---- Baseline JPEG encoder (grayscale-free, 4:4:4 color, quality ~75) ----
const W = 96;
const H = 64; // stored size; Orientation 6 means displayed as 64x96

const ZZ = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20,
  13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52,
  45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];
const QL = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113,
  92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
];
const QC = [
  17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99,
  47, 66, 99, 99, 99, 99, 99, 99, ...new Array(32).fill(99),
];
const DC_L_BITS = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const DC_L_VAL = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const DC_C_BITS = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0];
const DC_C_VAL = DC_L_VAL;
const AC_L_BITS = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
const AC_L_VAL = [
  0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07,
  0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0,
  0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28,
  0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49,
  0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
  0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
  0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7,
  0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5,
  0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
  0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
];
const AC_C_BITS = [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77];
const AC_C_VAL = [
  0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71,
  0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0,
  0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26,
  0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48,
  0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68,
  0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
  0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5,
  0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3,
  0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda,
  0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
];

function buildCodes(bits, vals) {
  const map = new Map();
  let code = 0;
  let k = 0;
  for (let len = 1; len <= 16; len++) {
    for (let i = 0; i < bits[len - 1]; i++) map.set(vals[k++], [code++, len]);
    code <<= 1;
  }
  return map;
}
const T = {
  dcL: buildCodes(DC_L_BITS, DC_L_VAL),
  dcC: buildCodes(DC_C_BITS, DC_C_VAL),
  acL: buildCodes(AC_L_BITS, AC_L_VAL),
  acC: buildCodes(AC_C_BITS, AC_C_VAL),
};

const out = [];
let bitBuf = 0;
let bitCnt = 0;
function putBits(code, len) {
  for (let i = len - 1; i >= 0; i--) {
    bitBuf = (bitBuf << 1) | ((code >> i) & 1);
    if (++bitCnt === 8) {
      out.push(bitBuf);
      if (bitBuf === 0xff) out.push(0);
      bitBuf = 0;
      bitCnt = 0;
    }
  }
}
function flushBits() {
  while (bitCnt !== 0) putBits(1, 1);
}
function category(v) {
  let a = Math.abs(v);
  let n = 0;
  while (a) {
    n++;
    a >>= 1;
  }
  return n;
}
function putValue(v, n) {
  if (n === 0) return;
  putBits(v < 0 ? v + (1 << n) - 1 : v, n);
}

const cosT = Array.from({ length: 8 }, (_, x) =>
  Array.from({ length: 8 }, (_, u) => Math.cos(((2 * x + 1) * u * Math.PI) / 16)),
);
function fdct(block) {
  const res = new Array(64);
  for (let v = 0; v < 8; v++) {
    for (let u = 0; u < 8; u++) {
      let s = 0;
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 8; x++) s += block[y * 8 + x] * cosT[x][u] * cosT[y][v];
      const cu = u === 0 ? Math.SQRT1_2 : 1;
      const cv = v === 0 ? Math.SQRT1_2 : 1;
      res[v * 8 + u] = 0.25 * cu * cv * s;
    }
  }
  return res;
}
function encodeBlock(block, q, dcT, acT, prevDc) {
  const f = fdct(block);
  const qz = ZZ.map((z) => Math.round(f[z] / q[z]));
  const diff = qz[0] - prevDc;
  const n = category(diff);
  putBits(...dcT.get(n));
  putValue(diff, n);
  let run = 0;
  for (let i = 1; i < 64; i++) {
    if (qz[i] === 0) {
      run++;
      continue;
    }
    while (run > 15) {
      putBits(...acT.get(0xf0));
      run -= 16;
    }
    const s = category(qz[i]);
    putBits(...acT.get((run << 4) | s));
    putValue(qz[i], s);
    run = 0;
  }
  if (run > 0) putBits(...acT.get(0x00));
  return qz[0];
}

function pixel(x, y) {
  // Smooth gradient plus a marker block so orientation is visible.
  const r = Math.round((x / (W - 1)) * 255);
  const g = Math.round((y / (H - 1)) * 255);
  const b = x < 16 && y < 16 ? 255 : 96;
  return [r, g, b];
}

function encodeJpegScan() {
  const mcusX = Math.ceil(W / 8);
  const mcusY = Math.ceil(H / 8);
  let pY = 0;
  let pCb = 0;
  let pCr = 0;
  for (let my = 0; my < mcusY; my++) {
    for (let mx = 0; mx < mcusX; mx++) {
      const Y = [];
      const Cb = [];
      const Cr = [];
      for (let j = 0; j < 8; j++) {
        for (let i = 0; i < 8; i++) {
          const x = Math.min(mx * 8 + i, W - 1);
          const y = Math.min(my * 8 + j, H - 1);
          const [r, g, b] = pixel(x, y);
          Y.push(0.299 * r + 0.587 * g + 0.114 * b - 128);
          Cb.push(-0.168736 * r - 0.331264 * g + 0.5 * b);
          Cr.push(0.5 * r - 0.418688 * g - 0.081312 * b);
        }
      }
      pY = encodeBlock(Y, QL, T.dcL, T.acL, pY);
      pCb = encodeBlock(Cb, QC, T.dcC, T.acC, pCb);
      pCr = encodeBlock(Cr, QC, T.dcC, T.acC, pCr);
    }
  }
  flushBits();
  return Buffer.from(out);
}

// ---- EXIF (little-endian TIFF) ----
function buildExif() {
  const LE = (n, size) => {
    const b = Buffer.alloc(size);
    if (size === 2) b.writeUInt16LE(n);
    else b.writeUInt32LE(n);
    return b;
  };
  const make = Buffer.from('FixtureCam\0', 'ascii');
  const model = Buffer.from('E2E-Model 1\0', 'ascii');
  // Layout: header(8) | IFD0 | data area | GPS IFD | GPS data
  const ifd0Count = 4; // Make, Model, Orientation, GPSInfo
  const ifd0Size = 2 + ifd0Count * 12 + 4;
  const dataStart = 8 + ifd0Size;
  const makeOff = dataStart;
  const modelOff = makeOff + make.length;
  const gpsIfdOff = modelOff + model.length;
  const gpsCount = 4; // LatRef, Lat, LonRef, Lon
  const gpsIfdSize = 2 + gpsCount * 12 + 4;
  const latOff = gpsIfdOff + gpsIfdSize;
  const lonOff = latOff + 24;

  const entry = (tag, type, count, valueBuf) => {
    const b = Buffer.alloc(12);
    b.writeUInt16LE(tag, 0);
    b.writeUInt16LE(type, 2);
    b.writeUInt32LE(count, 4);
    valueBuf.copy(b, 8);
    return b;
  };
  const inline4 = (buf) => Buffer.concat([buf, Buffer.alloc(4 - buf.length)]);

  const ifd0 = Buffer.concat([
    LE(ifd0Count, 2),
    entry(0x010f, 2, make.length, LE(makeOff, 4)),
    entry(0x0110, 2, model.length, LE(modelOff, 4)),
    entry(0x0112, 3, 1, inline4(LE(6, 2))),
    entry(0x8825, 4, 1, LE(gpsIfdOff, 4)),
    LE(0, 4),
  ]);
  const gps = Buffer.concat([
    LE(gpsCount, 2),
    entry(0x0001, 2, 2, inline4(Buffer.from('S\0', 'ascii'))),
    entry(0x0002, 5, 3, LE(latOff, 4)),
    entry(0x0003, 2, 2, inline4(Buffer.from('E\0', 'ascii'))),
    entry(0x0004, 5, 3, LE(lonOff, 4)),
    LE(0, 4),
  ]);
  const rat = (pairs) => {
    const b = Buffer.alloc(pairs.length * 8);
    pairs.forEach(([n, d], i) => {
      b.writeUInt32LE(n, i * 8);
      b.writeUInt32LE(d, i * 8 + 4);
    });
    return b;
  };
  // 6 deg 12' 30.5" S, 106 deg 49' 15.25" E
  const lat = rat([[6, 1], [12, 1], [3050, 100]]);
  const lon = rat([[106, 1], [49, 1], [1525, 100]]);
  const header = Buffer.from([0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0]);
  const tiff = Buffer.concat([header, ifd0, make, model, gps, lat, lon]);
  return Buffer.concat([Buffer.from('Exif\0\0', 'ascii'), tiff]);
}

function segment(marker, payload) {
  const h = Buffer.alloc(4);
  h.writeUInt16BE(0xff00 | marker, 0);
  h.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([h, payload]);
}
function dqt(id, table) {
  return segment(0xdb, Buffer.from([id, ...ZZ.map((z) => table[z])]));
}
function dht(cls, id, bits, vals) {
  return segment(0xc4, Buffer.from([(cls << 4) | id, ...bits, ...vals]));
}

const scan = encodeJpegScan();
const sof = Buffer.from([8, H >> 8, H & 255, W >> 8, W & 255, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]);
const sos = Buffer.from([3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]);
const jpeg = Buffer.concat([
  Buffer.from([0xff, 0xd8]),
  segment(0xe1, buildExif()),
  dqt(0, QL),
  dqt(1, QC),
  segment(0xc0, sof),
  dht(0, 0, DC_L_BITS, DC_L_VAL),
  dht(1, 0, AC_L_BITS, AC_L_VAL),
  dht(0, 1, DC_C_BITS, DC_C_VAL),
  dht(1, 1, AC_C_BITS, AC_C_VAL),
  segment(0xda, sos),
  scan,
  Buffer.from([0xff, 0xd9]),
]);

const target = path.join(path.dirname(fileURLToPath(import.meta.url)), 'exif-gps-sample.jpg');
writeFileSync(target, jpeg);
console.log(`wrote ${target} (${jpeg.length} bytes, stored ${W}x${H})`);
