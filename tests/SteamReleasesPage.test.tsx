import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import SteamReleasesPage from '../src/SteamReleasesPage';
import type { SteamRelease } from '../src/steamReleases';

const now = Date.parse('2026-12-17T12:00:00Z');
const makeRelease = (appId: number, daysAgo: number, title: string): SteamRelease => ({
  appId, title, kind: 'Free to Play', releaseDate: new Date(now - daysAgo * 86_400_000).toISOString(), genres: ['Action'], description: `${title} description`,
  steamUrl: `https://store.steampowered.com/app/${appId}/`, image: 'https://shared.akamai.steamstatic.com/store_item_assets/test.jpg',
});
const response = (releases: SteamRelease[], status = 200, headers = new Headers()) => new Response(JSON.stringify({ releases, checkedAt: now }), { status, headers });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('Steam releases page', () => {
  it('shows loading and empty states without inventing releases', async () => {
    let resolveRequest!: (value: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { resolveRequest = resolve; })));
    render(<SteamReleasesPage query="" />);
    expect(screen.getByRole('status')).toHaveTextContent('Checking new Steam releases');
    await act(async () => { resolveRequest(response([])); });
    expect(await screen.findByText('No verified free releases in this period')).toBeInTheDocument();
  });

  it('filters 7-day and 30-day listings, searches them and links safely to Steam', async () => {
    const releases = [makeRelease(1, 21, 'Older Free Game'), makeRelease(2, 1, 'Newest Free Game')];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(releases)));
    render(<SteamReleasesPage query="" />);
    expect(await screen.findByText('Newest Free Game')).toBeInTheDocument();
    expect(screen.queryByText('Older Free Game')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '30 days' }));
    expect(await screen.findByText('Older Free Game')).toBeInTheDocument();
    const steamLink = screen.getByRole('link', { name: 'Open Older Free Game on Steam' });
    expect(steamLink).toHaveAttribute('href', 'https://store.steampowered.com/app/1/');
    expect(steamLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(steamLink).toHaveAttribute('target', '_blank');
    fireEvent.click(screen.getByRole('button', { name: '7 days' }));
    expect(screen.queryByText('Older Free Game')).not.toBeInTheDocument();
  });

  it('shows an independent error, enforces Retry-After, then unlocks retry', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const limited = { ok: false, status: 429, headers: { get: (name: string) => name === 'Retry-After' ? '1' : null } } as unknown as Response;
    const empty = { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ releases: [], checkedAt: now }) } as unknown as Response;
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(limited)
      .mockResolvedValueOnce(empty);
    vi.stubGlobal('fetch', fetchMock);
    render(<SteamReleasesPage query="" />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    expect(screen.getByRole('alert')).toHaveTextContent('Steam is rate limiting release checks');
    const retry = screen.getByRole('button', { name: /Retry in/ });
    expect(retry).toBeDisabled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1250); });
    expect(screen.getByRole('button', { name: 'Retry Steam releases' })).toBeEnabled();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Retry Steam releases' }));
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    });
    expect(screen.getByText('No verified free releases in this period')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
