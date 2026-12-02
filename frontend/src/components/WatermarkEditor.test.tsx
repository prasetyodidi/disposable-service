// @vitest-environment jsdom
import React from 'react';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WatermarkEditor } from './WatermarkEditor';

// Navbar tidak relevan untuk perilaku editor.
vi.mock('./Navbar', () => ({ Navbar: () => null }));

const JPEG_HEAD = [0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

function jpegFile(name = 'ktp.jpg', extraBytes = 32): File {
  return new File([new Uint8Array([...JPEG_HEAD, ...new Array(extraBytes).fill(1)])], name, { type: 'image/jpeg' });
}

function pick(files: File[]) {
  fireEvent.change(screen.getByTestId('file-input'), { target: { files } });
}

function makeCtx() {
  const ctx: Record<string, unknown> = {
    globalAlpha: 1,
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineJoin: 'miter',
    textAlign: 'left',
    textBaseline: 'alphabetic',
  };
  for (const fn of [
    'drawImage',
    'clearRect',
    'fillRect',
    'fillText',
    'strokeText',
    'save',
    'restore',
    'translate',
    'rotate',
    'setTransform',
  ]) {
    ctx[fn] = vi.fn();
  }
  return ctx;
}

let ctx: ReturnType<typeof makeCtx>;
let bitmapSize = { width: 800, height: 600 };
let toBlobImpl: (cb: BlobCallback) => void;
let createUrl: ReturnType<typeof vi.fn>;
let revokeUrl: ReturnType<typeof vi.fn>;
let clickSpy: ReturnType<typeof vi.spyOn>;

/** Picks a file and waits for it to load. The default text is empty (Req 5.2), so type one unless told not to. */
async function loadValidImage(file = jpegFile(), withText = true) {
  pick([file]);
  await waitFor(() => expect(screen.getByTestId('file-caption')).toBeTruthy());
  if (withText) fireEvent.change(textInput(), { target: { value: 'Untuk verifikasi' } });
}

const downloadButton = () => screen.getByRole('button', { name: /Download|Mengekspor/ }) as HTMLButtonElement;
const resetButton = () => screen.getByRole('button', { name: /Reset/ });
const textInput = () => screen.getByLabelText('Teks watermark') as HTMLInputElement;

beforeEach(() => {
  ctx = makeCtx();
  bitmapSize = { width: 800, height: 600 };
  toBlobImpl = (cb) => cb(new Blob(['x'], { type: 'image/png' }));

  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ctx) as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(((cb: BlobCallback) => toBlobImpl(cb)) as never);
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({ ...bitmapSize, close: () => {} })),
  );
  if (!Blob.prototype.arrayBuffer) {
    Blob.prototype.arrayBuffer = function (this: Blob) {
      return new Promise<ArrayBuffer>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as ArrayBuffer);
        r.onerror = () => reject(r.error);
        r.readAsArrayBuffer(this);
      });
    };
  }

  createUrl = vi.fn(() => `blob:mock-${Math.random()}`);
  revokeUrl = vi.fn();
  (URL as unknown as Record<string, unknown>).createObjectURL = createUrl;
  (URL as unknown as Record<string, unknown>).revokeObjectURL = revokeUrl;
  clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('WatermarkEditor (Req 10.5)', () => {
  it('accepts a valid file and enables Download', async () => {
    render(<WatermarkEditor />);
    expect(downloadButton().disabled).toBe(true);
    await loadValidImage(jpegFile(), false);
    expect(screen.getByTestId('file-caption').textContent).toContain('ktp.jpg');
    expect(screen.getByTestId('file-caption').textContent).toContain('800 × 600');
    expect(downloadButton().disabled).toBe(true); // text still empty
    fireEvent.change(textInput(), { target: { value: 'Untuk verifikasi' } });
    expect(downloadButton().disabled).toBe(false);
  });

  it('rejects an unsupported file type', async () => {
    render(<WatermarkEditor />);
    pick([new File([new Uint8Array(10)], 'a.gif', { type: 'image/gif' })]);
    expect((await screen.findByText(/tidak didukung/i)).getAttribute('class')).toBeTruthy();
    expect(screen.queryByTestId('file-caption')).toBeNull();
    expect(downloadButton().disabled).toBe(true);
  });

  it('rejects a file larger than 25 MB', async () => {
    render(<WatermarkEditor />);
    const big = jpegFile();
    Object.defineProperty(big, 'size', { value: 26_214_401 });
    pick([big]);
    expect(await screen.findByText(/melebihi batas 25 MB/)).toBeTruthy();
    expect(screen.queryByTestId('file-caption')).toBeNull();
  });

  it('rejects an image above 40 megapixels before drawing it', async () => {
    bitmapSize = { width: 8000, height: 5001 };
    render(<WatermarkEditor />);
    pick([jpegFile()]);
    expect(await screen.findByText(/melebihi batas 40 megapiksel/)).toBeTruthy();
    expect(ctx.drawImage).not.toHaveBeenCalled();
    expect(screen.queryByTestId('file-caption')).toBeNull();
    expect(downloadButton().disabled).toBe(true);
  });

  it('uses only the first file and shows a notice', async () => {
    render(<WatermarkEditor />);
    pick([jpegFile('first.jpg'), jpegFile('second.jpg')]);
    await waitFor(() => expect(screen.getByTestId('file-caption')).toBeTruthy());
    expect(screen.getByTestId('file-caption').textContent).toContain('first.jpg');
    expect(screen.queryByText(/second\.jpg/)).toBeNull();
    expect(screen.getByRole('status').textContent).toMatch(/Hanya satu gambar/);
  });

  it('disables Download when the watermark text is empty', async () => {
    render(<WatermarkEditor />);
    await loadValidImage();
    fireEvent.change(textInput(), { target: { value: 'Untuk bank' } });
    expect(downloadButton().disabled).toBe(false);
    fireEvent.change(textInput(), { target: { value: '   ' } });
    expect(downloadButton().disabled).toBe(true);
    expect(screen.getByText(/tidak boleh kosong/i)).toBeTruthy();
  });

  it('clamps opacity and rotation to the allowed range', async () => {
    render(<WatermarkEditor />);
    await loadValidImage();
    fireEvent.change(textInput(), { target: { value: 'Uji' } });

    fireEvent.change(screen.getByLabelText(/^Opacity/), { target: { value: '100' } });
    expect(screen.getByText('Opacity (80%)')).toBeTruthy();
    expect(ctx.globalAlpha).toBeCloseTo(0.8, 5);
    fireEvent.change(screen.getByLabelText(/^Opacity/), { target: { value: '0' } });
    expect(screen.getByText('Opacity (5%)')).toBeTruthy();
    expect(ctx.globalAlpha).toBeCloseTo(0.05, 5);

    fireEvent.change(screen.getByLabelText(/^Rotasi/), { target: { value: '500' } });
    expect(screen.getByText('Rotasi (90°)')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Rotasi/), { target: { value: '-500' } });
    expect(screen.getByText('Rotasi (-90°)')).toBeTruthy();
    const rotate = ctx.rotate as ReturnType<typeof vi.fn>;
    const last = rotate.mock.calls[rotate.mock.calls.length - 1][0] as number;
    expect(last).toBeCloseTo(-Math.PI / 2, 5);
  });

  it('preset only sets the text and asks for confirmation after a manual edit', async () => {
    render(<WatermarkEditor />);
    await loadValidImage(jpegFile(), false);
    fireEvent.change(screen.getByLabelText(/^Opacity/), { target: { value: '55' } });
    fireEvent.change(screen.getByLabelText(/^Rotasi/), { target: { value: '20' } });
    fireEvent.click(screen.getByLabelText('Tunggal (single)'));
    fireEvent.click(screen.getByRole('radio', { name: 'Kanan bawah' }));

    const preset = screen.getByLabelText(/Jenis dokumen/) as HTMLSelectElement;
    fireEvent.change(preset, { target: { value: 'ktp' } });
    expect(textInput().value).toBe('Fotokopi KTP untuk keperluan verifikasi saja');
    expect(screen.getByText('Opacity (55%)')).toBeTruthy();
    expect(screen.getByText('Rotasi (20°)')).toBeTruthy();
    expect((screen.getByLabelText('Tunggal (single)') as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole('radio', { name: 'Kanan bawah' }).getAttribute('aria-checked')).toBe('true');

    // Manual edit, then another preset: text is kept until confirmed.
    fireEvent.change(textInput(), { target: { value: 'Teks saya' } });
    fireEvent.change(preset, { target: { value: 'sim' } });
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(textInput().value).toBe('Teks saya');
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(textInput().value).toBe('Teks saya');

    fireEvent.change(preset, { target: { value: 'sim' } });
    fireEvent.click(screen.getByRole('button', { name: 'Timpa teks' }));
    expect(textInput().value).toBe('Fotokopi SIM untuk keperluan verifikasi saja');
    expect(screen.getByText('Opacity (55%)')).toBeTruthy();
    expect(screen.getByText('Rotasi (20°)')).toBeTruthy();
  });

  it('revokes every object URL on Reset (createObjectURL count equals revokeObjectURL count)', async () => {
    render(<WatermarkEditor />);
    await loadValidImage();
    await act(async () => {
      fireEvent.click(downloadButton());
    });
    await waitFor(() => expect(createUrl).toHaveBeenCalledTimes(1));
    expect(revokeUrl).not.toHaveBeenCalled(); // delayed revoke has not fired yet
    fireEvent.click(resetButton());
    expect(revokeUrl).toHaveBeenCalledTimes(createUrl.mock.calls.length);
    for (const [url] of createUrl.mock.results.map((r) => [r.value])) {
      expect(revokeUrl).toHaveBeenCalledWith(url);
    }
    expect(screen.queryByTestId('file-caption')).toBeNull();
    expect(downloadButton().disabled).toBe(true);
  });

  it('revokes every object URL on unmount', async () => {
    const { unmount } = render(<WatermarkEditor />);
    await loadValidImage();
    await act(async () => {
      fireEvent.click(downloadButton());
    });
    await waitFor(() => expect(createUrl).toHaveBeenCalledTimes(1));
    expect(revokeUrl).not.toHaveBeenCalled();
    unmount();
    expect(revokeUrl).toHaveBeenCalledTimes(createUrl.mock.calls.length);
  });

  it('does not use fetch, XMLHttpRequest, EventSource, or WebSocket through pick, edit, download, and Reset', async () => {
    const fetchSpy = vi.fn();
    const xhrSpy = vi.fn();
    const esSpy = vi.fn();
    const wsSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('XMLHttpRequest', xhrSpy);
    vi.stubGlobal('EventSource', esSpy);
    vi.stubGlobal('WebSocket', wsSpy);

    render(<WatermarkEditor />);
    await loadValidImage();
    fireEvent.change(textInput(), { target: { value: 'Hanya untuk verifikasi' } });
    fireEvent.change(screen.getByLabelText(/^Opacity/), { target: { value: '40' } });
    fireEvent.click(screen.getByLabelText('Tunggal (single)'));
    await act(async () => {
      fireEvent.click(downloadButton());
    });
    await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(1));
    fireEvent.click(resetButton());

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(xhrSpy).not.toHaveBeenCalled();
    expect(esSpy).not.toHaveBeenCalled();
    expect(wsSpy).not.toHaveBeenCalled();
  });

  it('shows an alert and re-enables Download within 1 second when toBlob returns null', async () => {
    render(<WatermarkEditor />);
    await loadValidImage();
    toBlobImpl = (cb) => cb(null);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    await act(async () => {
      fireEvent.click(downloadButton());
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(screen.getByText(/lebih kecil/i).closest('[role="alert"]')).toBeTruthy();
    expect(downloadButton().disabled).toBe(false);
    expect(createUrl).not.toHaveBeenCalled();
  });
});

describe('privacy source scan (Req 9.5, 10.5)', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const srcRoot = join(here, '..');
  const libDir = join(srcRoot, 'lib');
  const files = [
    join(srcRoot, 'components', 'WatermarkEditor.tsx'),
    join(srcRoot, 'hooks', 'useWatermarkCanvas.ts'),
    join(libDir, 'drawWatermark.ts'),
    ...readdirSync(libDir)
      .filter((f) => /^watermark.*\.ts$/.test(f) && !/\.test\.ts$/.test(f))
      .map((f) => join(libDir, f)),
  ];
  const forbidden = ['fetch(', 'XMLHttpRequest', 'EventSource', 'WebSocket', 'localStorage', 'sessionStorage', 'indexedDB'];

  it('covers the watermark layout and filename modules', () => {
    expect(files.some((f) => f.endsWith('watermarkLayout.ts'))).toBe(true);
    expect(files.some((f) => f.endsWith('watermarkFilename.ts'))).toBe(true);
  });

  it.each(forbidden)('no watermark source uses %s', (token) => {
    for (const file of files) {
      expect(readFileSync(file, 'utf8'), file).not.toContain(token);
    }
  });
});
