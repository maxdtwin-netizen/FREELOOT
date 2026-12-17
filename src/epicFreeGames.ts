export type EpicPromotion = {
  id: string;
  title: string;
  description?: string;
  image?: string;
  url: string;
  startDate: string;
  endDate: string;
  originalPrice?: number;
  currency?: string;
  country: string;
  availabilityStatus: string;
};

type EpicPromotionWindow = { startDate?: unknown; endDate?: unknown; discountSetting?: { discountPercentage?: unknown } };
type EpicElement = {
  id?: unknown;
  title?: unknown;
  description?: unknown;
  productSlug?: unknown;
  urlSlug?: unknown;
  status?: unknown;
  keyImages?: Array<{ type?: unknown; url?: unknown }>;
  categories?: Array<{ path?: unknown }>;
  price?: { totalPrice?: { originalPrice?: unknown; currencyCode?: unknown; currencyInfo?: { decimals?: unknown } } };
  promotions?: { promotionalOffers?: Array<{ promotionalOffers?: EpicPromotionWindow[] }>; upcomingPromotionalOffers?: unknown[] };
};

function safeDate(value: unknown): number | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function safeStoreUrl(element: EpicElement): string | undefined {
  const rawSlug = typeof element.productSlug === 'string' ? element.productSlug : element.urlSlug;
  if (typeof rawSlug !== 'string' || !/^[a-z0-9][a-z0-9-]*$/i.test(rawSlug)) return undefined;
  return `https://store.epicgames.com/p/${encodeURIComponent(rawSlug)}`;
}

function safeArtwork(element: EpicElement): string | undefined {
  const images = Array.isArray(element.keyImages) ? element.keyImages : [];
  const candidates = [...images].sort((a, b) => {
    const score = (type: unknown) => type === 'OfferImageWide' ? 0 : type === 'DieselStoreFrontWide' ? 1 : type === 'OfferImageTall' ? 2 : 3;
    return score(a.type) - score(b.type);
  });
  for (const candidate of candidates) {
    if (typeof candidate.url !== 'string') continue;
    try { const url = new URL(candidate.url); if (url.protocol === 'https:' && url.hostname === 'cdn1.epicgames.com') return url.href; } catch { /* Skip malformed provider artwork. */ }
  }
  return undefined;
}

function activeZeroPricePromo(element: EpicElement, now: number): { startDate: string; endDate: string } | undefined {
  const groups = element.promotions?.promotionalOffers;
  if (!Array.isArray(groups)) return undefined;
  for (const group of groups) {
    for (const promo of Array.isArray(group.promotionalOffers) ? group.promotionalOffers : []) {
      const start = safeDate(promo.startDate);
      const end = safeDate(promo.endDate);
      // Epic's freeGamesPromotions payload uses discountPercentage 0 for a free claim.
      if (promo.discountSetting?.discountPercentage !== 0 || start === undefined || end === undefined || start > now || end <= now) continue;
      return { startDate: new Date(start).toISOString(), endDate: new Date(end).toISOString() };
    }
  }
  return undefined;
}

export function normalizeEpicFreePromotions(payload: unknown, country: string, now = Date.now()): EpicPromotion[] {
  if (!payload || typeof payload !== 'object') throw new Error('Epic Games Store returned an unexpected response.');
  const elements = (payload as { data?: { Catalog?: { searchStore?: { elements?: unknown } } } }).data?.Catalog?.searchStore?.elements;
  if (!Array.isArray(elements)) throw new Error('Epic Games Store returned an unexpected free games list.');
  const region = /^[A-Z]{2}$/.test(country) ? country : 'US';
  const seen = new Set<string>();
  const promotions: EpicPromotion[] = [];
  for (const value of elements) {
    if (!value || typeof value !== 'object') continue;
    const element = value as EpicElement;
    const id = typeof element.id === 'string' && element.id.trim() ? element.id.trim() : '';
    const title = typeof element.title === 'string' && element.title.trim() ? element.title.trim() : '';
    if (!id || !title || seen.has(id) || (typeof element.status === 'string' && element.status !== 'ACTIVE')) continue;
    // The Epic free-games endpoint includes free-to-play catalog entries. Only claimable
    // freeGames promotions belong here, and vaulted/listing categories indicate claim offers.
    const freeGameCategory = element.categories?.some(category => typeof category.path === 'string' && category.path.toLowerCase().startsWith('freegames/'));
    if (!freeGameCategory) continue;
    const promo = activeZeroPricePromo(element, now);
    const url = safeStoreUrl(element);
    if (!promo || !url) continue;
    seen.add(id);
    const original = element.price?.totalPrice?.originalPrice;
    const decimals = element.price?.totalPrice?.currencyInfo?.decimals;
    const divisor = typeof decimals === 'number' && Number.isInteger(decimals) && decimals >= 0 && decimals <= 4 ? 10 ** decimals : 100;
    promotions.push({
      id: `epic-${id}`,
      title,
      description: typeof element.description === 'string' && element.description.trim() ? element.description.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 360) : undefined,
      image: safeArtwork(element),
      url,
      startDate: promo.startDate,
      endDate: promo.endDate,
      originalPrice: typeof original === 'number' && Number.isFinite(original) && original > 0 ? original / divisor : undefined,
      currency: typeof element.price?.totalPrice?.currencyCode === 'string' ? element.price.totalPrice.currencyCode : undefined,
      country: region,
      availabilityStatus: 'ACTIVE',
    });
  }
  return promotions;
}
