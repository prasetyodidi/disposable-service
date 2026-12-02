// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
vi.mock('./BurnButton', () => ({ BurnButton: () => <div /> }));
vi.mock('./ThemeToggle', () => ({ ThemeToggle: () => <div /> }));
vi.mock('./ActiveSessionsModal', () => ({ ActiveSessionsModal: () => null }));
vi.mock('./McpTokensPanel', () => ({ McpTokensPanel: () => null }));
vi.mock('./PageShell', () => ({
  PageShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
import { DashboardView } from './DashboardView';
afterEach(() => cleanup());
describe('DashboardView Watermark Dokumen card', () => {
  it('contains exactly one link to /watermark, with the text "Watermark Dokumen"', () => {
    const { container } = render(<DashboardView />);
    const links = container.querySelectorAll('a[href="/watermark"]');
    expect(links).toHaveLength(1);
    expect(container.textContent).toContain('Watermark Dokumen');
  });
});
