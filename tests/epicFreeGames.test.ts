import { afterEach, describe, expect, it, vi } from 'vitest';
import { classifyOffer, filterOfferGroups, groupDuplicateOffers, groupsForSection } from '../src/offerDiscovery';
import { fetchProvider, ProviderRequestError } from '../src/api';
import { normalizeEpicFreePromotions } from '../src/epicFreeGames';
import epicHandler from '../netlify/functions/epic-free-games';
import type { Offer } from '../src/api';

const now = Date.parse('2026-12-17T17:00:00Z');
// Current shape sampled from Epic's first-party freeGamesPromotions response for My Time at Sandrock.
const sandrock = {
  id: 'b5d4165634b946f2a40e5162a7b6288f', title: 'My Time at Sandrock', description: 'My Time at Sandrock',
  status: 'ACTIVE', productSlug: 'my-time-at-sandrock', isCodeRedemptionOnly: true,
  keyImages: [{ type: 'OfferImageWide', url: 'https://cdn1.epicgames.com/offer/sandrock-wide' }],
  categories: [{ path: 'freegames/vaulted' }, { path: 'freegames' }, { path: 'games' }],
  price: { totalPrice: { originalPrice: 0, discountPrice: 0, currencyCode: 'USD' } },
  promotions: { promotionalOffers: [{ promotionalOffers: [{ startDate: '2026-12-17T16:00:00Z', endDate: '2026-12-18T16:00:00Z', discountSetting: { discountPercentage: 0 } }] }], upcomingPromotionalOffers: [] },
};
const payload = (elements: unknown[]) => ({ data: { Catalog: { searchStore: { elements } } } });
const epicOffers = (elements: unknown[], country = 'US') => normalizeEpicFreePromotions(payload(elements), country, now);
const offer = (extra: Partial<Offer>): Offer => ({ id: 'test', title: 'My Time at Sandrock', description: '', url: 'https://store.epicgames.com/p/my-time-at-sandrock', source: 'Epic Games Store', category: 'Free Promotion', platforms: ['PC'], checkedAt: now, ...extra });
const response = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), { status: 200, ...init, headers: init.headers });

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('Epic Games Store free promotions', () => {
  it('normalizes Sandrock from Epic fields as an active regional Free Promotion with exact dates and official URL', () => {
    expect(epicOffers([sandrock], 'PL')).toEqual([expect.objectContaining({
      id: `epic-${sandrock.id}`, title: 'My Time at Sandrock', country: 'PL', availabilityStatus: 'ACTIVE',
      startDate: '2026-12-17T16:00:00.000Z', endDate: '2026-12-18T16:00:00.000Z',
      url: 'https://store.epicgames.com/p/my-time-at-sandrock', image: sandrock.keyImages[0].url, originalPrice: undefined,
    })]);
  });

  it('excludes expired, future, nonzero-discount, inactive and non-freegames catalog entries', () => {
    const make = (overrides: Record<string, unknown> = {}) => ({ ...sandrock, ...overrides, promotions: overrides.promotions ?? sandrock.promotions });
    expect(epicOffers([make({ promotions: { promotionalOffers: [{ promotionalOffers: [{ startDate: '2026-12-16T00:00:00Z', endDate: '2026-12-17T16:59:59Z', discountSetting: { discountPercentage: 0 } }] }] } })])).toHaveLength(0);
    expect(epicOffers([make({ promotions: { promotionalOffers: [{ promotionalOffers: [{ startDate: '2026-12-17T17:00:01Z', endDate: '2026-12-18T16:00:00Z', discountSetting: { discountPercentage: 0 } }] }] } })])).toHaveLength(0);
    expect(epicOffers([make({ status: 'INACTIVE' })])).toHaveLength(0);
    expect(epicOffers([make({ categories: [{ path: 'games' }] })])).toHaveLength(0);
    expect(epicOffers([make({ promotions: { promotionalOffers: [{ promotionalOffers: [{ startDate: '2026-12-17T16:00:00Z', endDate: '2026-12-18T16:00:00Z', discountSetting: { discountPercentage: 15 } }] }] } })])).toHaveLength(0);
  });

  it('deduplicates repeated Epic catalog IDs and rejects unsafe slugs or images', () => {
    expect(epicOffers([sandrock, sandrock])).toHaveLength(1);
    expect(epicOffers([{ ...sandrock, productSlug: 'https://phish.test' }])).toHaveLength(0);
    expect(epicOffers([{ ...sandrock, keyImages: [{ type: 'OfferImageWide', url: 'http://phish.test/art.jpg' }] }])[0].image).toBeUndefined();
  });

  it('supports the Free Games category and both Free Games and Free Promotions shelves without labeling it permanent F2P', () => {
    const epic = offer({});
    expect(classifyOffer(epic)).toBe('Free Promotion');
    const groups = groupDuplicateOffers([epic]);
    expect(filterOfferGroups(groups, { query: '', category: 'Free Game', platform: 'All platforms' })).toHaveLength(1);
    expect(groupsForSection(groups, 'Free Game')).toHaveLength(1);
    expect(groupsForSection(groups, 'Free Promotions')).toHaveLength(1);
  });

  it('calls the same-origin provider function with the current browser region and preserves provider timestamps', async () => {
    const fetch = vi.fn().mockResolvedValue(response({ offers: [{ id: `epic-${sandrock.id}`, title: sandrock.title, url: 'https://store.epicgames.com/p/my-time-at-sandrock', startDate: '2026-12-17T16:00:00Z', endDate: '2026-12-18T16:00:00Z', priceOriginal: 0, availabilityStatus: 'ACTIVE' }], checkedAt: now, country: 'PL' }));
    vi.stubGlobal('fetch', fetch);
    const result = await fetchProvider('Epic Games Store');
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/^\/\.netlify\/functions\/epic-free-games\?country=[A-Z]{2}$/), expect.objectContaining({ headers: { Accept: 'application/json' } }));
    expect(result).toMatchObject({ checkedAt: now, region: 'PL', offers: [expect.objectContaining({ title: sandrock.title, source: 'Epic Games Store', category: 'Free Promotion', price: 'Free', endDate: '2026-12-18T16:00:00Z' })] });
  });

  it('surfaces Epic errors and Retry-After independently', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ error: 'slow down' }, { status: 429, headers: new Headers({ 'Retry-After': '8' }) })));
    await expect(fetchProvider('Epic Games Store')).rejects.toMatchObject({ status: 429, retryAfterMs: 8000 });
  });

  it('serves country-specific active promotion data through the bounded Netlify function response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(payload([sandrock]))));
    const result = await epicHandler(new Request('https://example.net/.netlify/functions/epic-free-games?country=PL'));
    const body = await result.json();
    expect(result.status).toBe(200);
    expect(result.headers.get('Cache-Control')).toContain('s-maxage=900');
    expect(body).toMatchObject({ country: 'PL', offers: [expect.objectContaining({ title: sandrock.title, startDate: '2026-12-17T16:00:00.000Z', endDate: '2026-12-18T16:00:00.000Z', url: 'https://store.epicgames.com/p/my-time-at-sandrock' })] });
  });

  it('fails closed on malformed Epic JSON shapes', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ data: {} })));
    const result = await epicHandler(new Request('https://example.net/.netlify/functions/epic-free-games'));
    expect(result.status).toBe(502);
    expect(await result.json()).toMatchObject({ error: expect.stringContaining('unexpected') });
  });
});
