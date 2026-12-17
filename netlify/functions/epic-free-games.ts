import { normalizeEpicFreePromotions } from '../../src/epicFreeGames';

const CACHE = 'public, max-age=120, s-maxage=900, stale-while-revalidate=3600';

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': CACHE, 'X-Content-Type-Options': 'nosniff', ...headers } });
}

export default async function handler(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const requestedCountry = (params.get('country') ?? 'US').toUpperCase();
  const country = /^[A-Z]{2}$/.test(requestedCountry) ? requestedCountry : 'US';
  const locale = country === 'US' ? 'en-US' : `en-${country}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error('Epic Games Store request timed out.')), 8000);
  try {
    const endpoint = new URL('https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions');
    endpoint.searchParams.set('locale', locale);
    endpoint.searchParams.set('country', country);
    endpoint.searchParams.set('allowCountries', country);
    const response = await fetch(endpoint, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!response.ok) {
      const retryAfter = response.headers.get('Retry-After');
      return json(response.status === 429 ? 429 : 502, { error: response.status === 429 ? 'Epic Games Store is rate limiting giveaway checks.' : `Epic Games Store returned HTTP ${response.status}.` }, {
        'Cache-Control': 'no-store', ...(retryAfter ? { 'Retry-After': retryAfter } : {}),
      });
    }
    let payload: unknown;
    try { payload = await response.json(); } catch { return json(502, { error: 'Epic Games Store returned invalid JSON.' }, { 'Cache-Control': 'no-store' }); }
    const checkedAt = Date.now();
    const offers = normalizeEpicFreePromotions(payload, country, checkedAt).map(promo => ({
      id: promo.id, title: promo.title, description: promo.description, image: promo.image, url: promo.url,
      startDate: promo.startDate, endDate: promo.endDate, priceOriginal: promo.originalPrice, currency: promo.currency,
      availabilityStatus: promo.availabilityStatus,
    }));
    return json(200, { offers, checkedAt, country });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    return json(502, { error: message.includes('unexpected') ? message : 'Epic Games Store giveaway data is temporarily unavailable.' }, { 'Cache-Control': 'no-store' });
  } finally { clearTimeout(timeout); }
}
