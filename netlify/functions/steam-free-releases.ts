import { eligibleSteamRelease, type SteamAppDetails, type SteamFeaturedItem, type SteamRelease } from '../../src/steamReleases';

type SteamFeaturedResponse = { new_releases?: { items?: unknown } };
type SteamDetailsEnvelope = Record<string, { success?: boolean; data?: SteamAppDetails }>;

const steamHeaders = { Accept: 'application/json' };
const cacheHeaders = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=300, s-maxage=21600, stale-while-revalidate=86400',
  'X-Content-Type-Options': 'nosniff',
};

function response(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cacheHeaders, ...headers } });
}

async function fetchJson(url: string, signal: AbortSignal): Promise<{ data: unknown; response: Response }> {
  const result = await fetch(url, { headers: steamHeaders, signal });
  if (!result.ok) {
    const retryAfter = result.headers.get('Retry-After');
    const error = new Error(`Steam returned HTTP ${result.status}`) as Error & { status?: number; retryAfter?: string };
    error.status = result.status;
    error.retryAfter = retryAfter ?? undefined;
    throw error;
  }
  let data: unknown;
  try { data = await result.json(); } catch { throw new Error('Steam returned invalid JSON'); }
  return { data, response: result };
}

function steamFailure(error: unknown): Response {
  const status = typeof error === 'object' && error && 'status' in error ? Number(error.status) : undefined;
  const retryAfter = typeof error === 'object' && error && 'retryAfter' in error && typeof error.retryAfter === 'string' ? error.retryAfter : undefined;
  return response(status === 429 ? 429 : 502, { error: status === 429 ? 'Steam is rate limiting release checks.' : 'Steam release data is temporarily unavailable.' }, {
    'Cache-Control': 'no-store',
    ...(retryAfter ? { 'Retry-After': retryAfter } : {}),
  });
}

async function mapConcurrent<T, R>(items: T[], concurrency: number, mapper: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await mapper(items[index]);
    }
  }));
  return results;
}

export default async function handler(_request: Request): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error('Steam request timed out')), 8500);
  try {
    const featuredUrl = 'https://store.steampowered.com/api/featuredcategories?cc=US&l=en';
    const featuredResult = await fetchJson(featuredUrl, controller.signal);
    const featured = featuredResult.data as SteamFeaturedResponse | null;
    const rawItems = featured?.new_releases?.items;
    if (!Array.isArray(rawItems)) throw new Error('Steam returned an unexpected release list');

    const seen = new Set<number>();
    const items = rawItems.filter((value): value is Record<string, unknown> => {
      if (!value || typeof value !== 'object') return false;
      const item = value as SteamFeaturedItem;
      const id = typeof item.id === 'number' ? item.id : typeof item.id === 'string' && /^\d+$/.test(item.id) ? Number(item.id) : NaN;
      if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) return false;
      seen.add(id);
      return true;
    }).slice(0, 30);

    const checkedAt = Date.now();
    let failedChecks = 0;
    const releases = (await mapConcurrent(items, 5, async item => {
      try {
        const appId = Number(item.id);
        const detailResult = await fetchJson(`https://store.steampowered.com/api/appdetails?appids=${appId}&cc=US&l=en`, controller.signal);
        const envelope = detailResult.data as SteamDetailsEnvelope | null;
        const entry = envelope?.[String(appId)];
        return entry?.success ? eligibleSteamRelease(item, entry.data, checkedAt, 30) : undefined;
      } catch (error) {
        if (typeof error === 'object' && error && 'status' in error && Number(error.status) === 429) {
          controller.abort(new Error('Steam rate limited the release check'));
          throw error;
        }
        failedChecks += 1;
        return undefined;
      }
    })).filter((release): release is SteamRelease => release !== undefined);

    if (items.length > 0 && failedChecks === items.length) throw new Error('Steam app details could not be checked');
    releases.sort((left, right) => Date.parse(right.releaseDate) - Date.parse(left.releaseDate));
    return response(200, { releases, checkedAt });
  } catch (error) {
    return steamFailure(error);
  } finally {
    clearTimeout(timeout);
  }
}
