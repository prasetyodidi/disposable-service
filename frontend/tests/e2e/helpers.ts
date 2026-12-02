import type { APIRequestContext, Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const E2E_PASSWORD = 'e2e-watermark-password';

export const FIXTURE_JPEG = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'exif-gps-sample.jpg',
);

/**
 * Programmatic login. `/api/auth/setup` only succeeds the first time (it fails
 * once a password exists), so its status is ignored; login must succeed.
 * Pass `page.context().request` so the session cookie lands in the browser context.
 */
export async function login(request: APIRequestContext, password = E2E_PASSWORD): Promise<void> {
  await request.post('/api/auth/setup', { data: { password } });
  const res = await request.post('/api/auth/login', { data: { password } });
  if (!res.ok()) {
    throw new Error(`login failed with status ${res.status()}`);
  }
}

declare global {
  interface Window {
    __objectUrls: { created: number; revoked: number; active: Set<string> };
  }
}

/** Counts URL.createObjectURL / revokeObjectURL calls in window.__objectUrls. */
export async function trackObjectUrls(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const state = { created: 0, revoked: 0, active: new Set<string>() };
    (window as unknown as { __objectUrls: typeof state }).__objectUrls = state;
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (obj: Blob | MediaSource) => {
      const url = create(obj);
      state.created++;
      state.active.add(url);
      return url;
    };
    URL.revokeObjectURL = (url: string) => {
      state.revoked++;
      state.active.delete(url);
      revoke(url);
    };
  });
}

/** Number of object URLs created but not yet revoked. */
export function activeObjectUrls(page: Page): Promise<number> {
  return page.evaluate(() => window.__objectUrls.active.size);
}

export interface ExifInfo {
  isJpeg: boolean;
  hasExif: boolean;
  hasGps: boolean;
  tags: number[];
  make?: string;
  model?: string;
  orientation?: number;
}

/** Minimal JPEG EXIF reader: finds APP1 "Exif" and walks IFD0 plus the GPS IFD. */
export function parseExif(buf: Uint8Array): ExifInfo {
  const info: ExifInfo = { isJpeg: false, hasExif: false, hasGps: false, tags: [] };
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return info;
  info.isJpeg = true;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let pos = 2;
  while (pos + 4 <= buf.length && buf[pos] === 0xff) {
    const marker = buf[pos + 1];
    if (marker === 0xda || marker === 0xd9) break;
    const len = dv.getUint16(pos + 2);
    const start = pos + 4;
    const isExif =
      marker === 0xe1 &&
      buf[start] === 0x45 && buf[start + 1] === 0x78 && buf[start + 2] === 0x69 && buf[start + 3] === 0x66;
    if (isExif) {
      info.hasExif = true;
      readTiff(dv, start + 6, start - 2 + len, info);
    }
    pos += 2 + len;
  }
  return info;
}

function readTiff(dv: DataView, base: number, end: number, info: ExifInfo): void {
  if (base + 8 > end) return;
  const le = dv.getUint16(base) === 0x4949;
  const u16 = (o: number) => dv.getUint16(o, le);
  const u32 = (o: number) => dv.getUint32(o, le);
  const ascii = (off: number, count: number) => {
    const at = count <= 4 ? off : base + u32(off);
    let s = '';
    for (let i = 0; i < count && at + i < end; i++) {
      const c = dv.getUint8(at + i);
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  };
  const walk = (ifdOff: number, isGps: boolean) => {
    let p = base + ifdOff;
    if (p + 2 > end) return;
    const n = u16(p);
    p += 2;
    for (let i = 0; i < n && p + 12 <= end; i++, p += 12) {
      const tag = u16(p);
      const count = u32(p + 4);
      info.tags.push(isGps ? 0x10000 + tag : tag);
      if (isGps) {
        info.hasGps = true;
      } else if (tag === 0x010f) info.make = ascii(p + 8, count);
      else if (tag === 0x0110) info.model = ascii(p + 8, count);
      else if (tag === 0x0112) info.orientation = u16(p + 8);
      else if (tag === 0x8825) {
        info.hasGps = true;
        walk(u32(p + 8), true);
      }
    }
  };
  walk(u32(base + 4), false);
}

/** Pixel size of a JPEG (from the SOF marker) or PNG (from IHDR). */
export function imageSize(buf: Uint8Array): { width: number; height: number } | null {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (buf[0] === 0x89 && buf[1] === 0x50) return { width: dv.getUint32(16), height: dv.getUint32(20) };
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let pos = 2;
  while (pos + 9 < buf.length) {
    const marker = buf[pos + 1];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: dv.getUint16(pos + 5), width: dv.getUint16(pos + 7) };
    }
    pos += 2 + dv.getUint16(pos + 2);
  }
  return null;
}
