import { afterEach, describe, expect, it, vi } from 'vitest';
import { eligibleSteamRelease, fetchSteamReleases, filterSteamReleases, normalizeSteamReleases, type SteamAppDetails, type SteamFeaturedItem, type SteamRelease } from '../src/steamReleases';
import handler from '../netlify/functions/steam-free-releases';

const now = Date.parse('2026-12-17T12:00:00Z');
const item = (id = 10, extra: Partial<SteamFeaturedItem> = {}): SteamFeaturedItem => ({ id, name: `Game ${id}`, header_image: 'https://shared.akamai.steamstatic.com/store_item_assets/test.jpg', ...extra });
const details = (extra: Partial<SteamAppDetails> = {}): SteamAppDetails => ({
  type: 'game', name: 'New Game', is_free: true,
  release_date: { coming_soon: false, date: 'Dec 16, 2026' },
  genres: [{ description: 'Action' }], categories: [],
  short_description: 'A new game', header_image: 'https://shared.akamai.steamstatic.com/store_item_assets/test.jpg',
  ...extra,
});
const listedRelease = (appId: number, daysAgo: number): SteamRelease => ({
  appId, title: `Game ${appId}`, kind: 'Free to Play', releaseDate: new Date(now - daysAgo * 86_400_000).toISOString(), genres: [], steamUrl: `https://store.steampowered.com/app/${appId}/`,
});
const jsonResponse = (data: unknown, status = 200, headers = new Headers()): Response => new Response(JSON.stringify(data), { status, headers });

afterEach(() => vi.unstubAllGlobals());

describe('Steam free release eligibility', () => {
  it('labels permanent free-to-play games only when Steam marks the app free', () => {
    expect(eligibleSteamRelease(item(), details(), now)?.kind).toBe('Free to Play');
    expect(eligibleSteamRelease(item(), details({ is_free: false }), now)).toBeUndefined();
    expect(eligibleSteamRelease(item(10, { original_price: 1999 }), details(), now)).toBeUndefined();
  });

  it('classifies paid games temporarily at zero as a promotion', () => {
    expect(eligibleSteamRelease(item(11, { original_price: 1999, final_price: 0 }), details({ is_free: false }), now)?.kind).toBe('Free Promotion');
    expect(eligibleSteamRelease(item(11, { original_price: 0, final_price: 0 }), details({ is_free: false }), now)).toBeUndefined();
  });

  it('distinguishes free weekends, demos, playtests and DLC', () => {
    expect(eligibleSteamRelease(item(12, { original_price: 1999, final_price: 0 }), details({ is_free: false, short_description: 'Try the Free Weekend now.' }), now)?.kind).toBe('Free Weekend');
    expect(eligibleSteamRelease(item(13), details({ type: 'demo', fullgame: { appid: 14, name: 'Base game' } }), now)?.kind).toBe('Demo');
    expect(eligibleSteamRelease(item(15), details({ name: 'New Game Playtest' }), now)?.kind).toBe('Playtest');
    expect(eligibleSteamRelease(item(16), details({ type: 'dlc' }), now)?.kind).toBe('Free DLC');
  });

  it('uses only supplied future promotion end dates and safe Steam artwork', () => {
    const result = eligibleSteamRelease(item(17, { discount_expiration: Math.floor((now + 3_600_000) / 1000) }), details(), now)!;
    expect(result.promotionEndsAt).toBe(new Date(now + 3_600_000).toISOString());
    expect(eligibleSteamRelease(item(18, { header_image: 'javascript:alert(1)' }), details({ header_image: 'http://example.test/a.jpg' }), now)?.image).toBeUndefined();
  });

  it('filters 7-day and 30-day windows and sorts newest first', () => {
    const releases = [listedRelease(1, 21), listedRelease(2, 1), listedRelease(3, 8), listedRelease(4, 30), { ...listedRelease(5, 1), kind: 'Free Weekend' as const, promotionEndsAt: new Date(now - 1).toISOString() }];
    expect(filterSteamReleases(releases, 7, now).map(game => game.appId)).toEqual([2]);
    expect(filterSteamReleases(releases, 30, now).map(game => game.appId)).toEqual([2, 3, 1, 4]);
  });

  it('deduplicates app IDs, sorts and handles missing metadata without inventing fields', () => {
    const items = [item(20), item(20, { name: 'Duplicate title' }), item(21)];
    const metadata = {
      '20': { success: true, data: details({ release_date: { date: 'Dec 15, 2026', coming_soon: false }, genres: undefined, short_description: undefined }) },
      '21': { success: false as const },
    };
    const result = normalizeSteamReleases(items, metadata, now);
    expect(result).toHaveLength(1);
    expect(result[0].appId).toBe(20);
    expect(result[0].genres).toEqual([]);
    expect(result[0].description).toBeUndefined();
  });

  it('does not include unknown, paid, future-dated or older-than-30-day items', () => {
    expect(eligibleSteamRelease(item(), undefined, now)).toBeUndefined();
    expect(eligibleSteamRelease(item(), details({ release_date: { date: 'Jan 1, 2027', coming_soon: false } }), now)).toBeUndefined();
    expect(eligibleSteamRelease(item(), details({ release_date: { date: 'Oct 1, 2026', coming_soon: false } }), now)).toBeUndefined();
  });
});

describe('Steam release request handling', () => {
  it('parses an empty successful feed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ releases: [], checkedAt: now })));
    await expect(fetchSteamReleases()).resolves.toEqual({ releases: [], checkedAt: now });
  });

  it('discards malformed, duplicate and unsafe release records from the function response', async () => {
    const safe = { appId: 90, title: 'Safe Game', kind: 'Free to Play', releaseDate: '2026-12-16T00:00:00.000Z', genres: ['Action'], steamUrl: 'https://store.steampowered.com/app/90/' };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ releases: [safe, safe, { ...safe, appId: 91, steamUrl: 'javascript:alert(1)' }, { title: 'Missing required data' }], checkedAt: now })));
    const result = await fetchSteamReleases();
    expect(result.releases).toHaveLength(1);
    expect(result.releases[0].steamUrl).toBe('https://store.steampowered.com/app/90/');
  });

  it('surfaces HTTP failures and Retry-After seconds', async () => {
    const headers = new Headers({ 'Retry-After': '12' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, 429, headers)));
    await expect(fetchSteamReleases()).rejects.toMatchObject({ status: 429, retryAfterMs: 12000 });
  });

  it('respects Retry-After HTTP dates', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const headers = new Headers({ 'Retry-After': new Date(now + 5000).toUTCString() });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, 429, headers)));
    await expect(fetchSteamReleases()).rejects.toMatchObject({ status: 429, retryAfterMs: 5000 });
    vi.useRealTimers();
  });

  it('returns no invented results for a valid empty Steam release source', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ new_releases: { items: [] } })));
    const result = await handler(new Request('https://freeloot.test/.netlify/functions/steam-free-releases'));
    expect(result.status).toBe(200);
    await expect(result.json()).resolves.toMatchObject({ releases: [] });
  });

  it('isolates malformed Steam details and returns a real eligible result', async () => {
    const releaseDate = new Date().toLocaleDateString('en-US', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });

    const searchHtml = `
      <a href="https://store.steampowered.com/app/31/"
         data-ds-appid="31" class="search_result_row">
        <div class="search_name"><span class="title">Verified Free Game</span></div>
        <div class="search_released responsive_secondrow">${releaseDate}</div>
        <div class="search_price_discount_combined" data-price-final="0"></div>
      </a>
      <a href="https://store.steampowered.com/app/32/"
         data-ds-appid="32" class="search_result_row">
        <div class="search_name"><span class="title">Malformed Game</span></div>
        <div class="search_released responsive_secondrow">${releaseDate}</div>
        <div class="search_price_discount_combined" data-price-final="0"></div>
      </a>
    `;

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);

      if (url.includes('/search/results/')) {
        expect(url).toContain('maxprice=free');
        expect(url).toContain('category1=998');
        return new Response(url.includes('start=0') ? searchHtml : '', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      }

      if (url.includes('appids=31')) {
        return jsonResponse({
          '31': { success: true, data: details({ name: 'Verified Free Game' }) },
        });
      }

      return jsonResponse({ '32': { success: false } });
    });

    vi.stubGlobal('fetch', fetchMock);

    const result = await handler(new Request('https://freeloot.test/.netlify/functions/steam-free-releases'));

    expect(result.status).toBe(200);
    expect((await result.json()).releases.map((release: SteamRelease) => release.title))
      .toEqual(['Verified Free Game']);
    expect(fetchMock).toHaveBeenCalled();
  });

  it('reports Steam outages instead of returning a false empty state', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const result = await handler(new Request('https://freeloot.test/.netlify/functions/steam-free-releases'));
    expect(result.status).toBe(502);
    await expect(result.json()).resolves.toMatchObject({ error: expect.stringContaining('unavailable') });
  });
});
