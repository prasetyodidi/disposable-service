// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, act } from '@testing-library/react';
vi.mock('./Navbar', () => ({ Navbar: () => null }));
vi.mock('./FloatingMonitor', () => ({ FloatingMonitor: () => <div data-testid="floating-monitor" /> }));
import { AppRouter } from './AppRouter';
import { BurnOverlay } from './BurnOverlay';
import { BURN_START_EVENT } from './BurnButton';

// Validates: Requirements 7.7, 7.8, 7.9, 10.9
let eventSourceSpy: ReturnType<typeof vi.fn>;
let createUrl: ReturnType<typeof vi.fn>;
let revokeUrl: ReturnType<typeof vi.fn>;

beforeEach(() => {
  eventSourceSpy = vi.fn();
  vi.stubGlobal('EventSource', eventSourceSpy);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      json: async () => ({ is_claimed: true, is_authenticated: true }),
    })),
  );
  const ctx: Record<string, unknown> = { globalAlpha: 1 };
  for (const fn of ['drawImage', 'clearRect', 'fillRect', 'fillText', 'strokeText', 'save', 'restore', 'translate', 'rotate', 'setTransform']) {
    ctx[fn] = vi.fn();
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ctx) as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(((cb: BlobCallback) =>
    cb(new Blob(['x'], { type: 'image/png' }))) as never);
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 800, height: 600, close: () => {} })));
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
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('AppRouter on the watermark page', () => {
  it('does not render FloatingMonitor and creates no EventSource', async () => {
    render(<AppRouter page="watermark" />);
    await screen.findByLabelText('Teks watermark');
    expect(screen.queryByTestId('floating-monitor')).toBeNull();
    expect(eventSourceSpy).not.toHaveBeenCalled();
  });

  it('still renders FloatingMonitor on the dashboard-style pages (control)', async () => {
    render(<AppRouter page="scrubber" />);
    await screen.findByTestId('floating-monitor');
  });

  it('releases everything when "workspace:burn-start" is dispatched', async () => {
    const { container } = render(<AppRouter page="watermark" />);
    const input = await screen.findByTestId('file-input');
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(40).fill(1)]);
    fireEvent.change(input, { target: { files: [new File([jpeg], 'ktp.jpg', { type: 'image/jpeg' })] } });
    await waitFor(() => expect(screen.getByTestId('file-caption')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Teks watermark'), { target: { value: 'Untuk verifikasi' } });
    fireEvent.click(screen.getByRole('button', { name: /Download/ }));
    await waitFor(() => expect(createUrl).toHaveBeenCalled());
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;
    expect(canvas.width).toBeGreaterThan(0);
    const revokedBefore = revokeUrl.mock.calls.length;

    act(() => {
      window.dispatchEvent(new CustomEvent(BURN_START_EVENT));
    });

    expect(BURN_START_EVENT).toBe('workspace:burn-start');
    expect(revokeUrl.mock.calls.length).toBeGreaterThan(revokedBefore);
    expect(revokeUrl.mock.calls.length).toBe(createUrl.mock.calls.length);
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
    expect(screen.queryByTestId('file-caption')).toBeNull();
  });
});

describe('BurnOverlay SSE', () => {
  it('does not open an EventSource when disableSse is set', () => {
    render(<BurnOverlay report={null} onReport={() => {}} disableSse />);
    expect(eventSourceSpy).not.toHaveBeenCalled();
  });

  it('opens GET /api/burn/events when SSE is enabled (control)', () => {
    const opened = vi.fn();
    class ES {
      static CLOSED = 2;
      readyState = 0;
      onerror = null;
      constructor(public url: string) {
        opened(url);
      }
      addEventListener() {}
      removeEventListener() {}
      close() {}
    }
    vi.stubGlobal('EventSource', ES);
    render(<BurnOverlay report={null} onReport={() => {}} />);
    expect(opened).toHaveBeenCalledWith('/api/burn/events');
  });
});
