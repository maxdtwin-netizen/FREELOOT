import { eligibleSteamRelease, type SteamAppDetails, type SteamFeaturedItem, type SteamRelease } from '../../src/steamReleases';

type SearchCandidate = SteamFeaturedItem & { releaseDate: string };
type SteamDetailsEnvelope = Record<string, { success?: boolean; data?: SteamAppDetails }>;

const MAX_SEARCH_PAGES = 5;
const MAX_DETAIL_CHECKS = 40;
const DETAIL_CONCURRENCY = 5;
const REQUEST_TIMEOUT_MS = 8500;
const DAY_MS = 24 * 60 * 60 * 1000;

const steamHeaders = {
  Accept: 'application/json, text/html;q=0.9',
  'User-Agent': 'FREELOOT/1.0 Steam free release discovery',
};

const cacheHeaders = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=60, s-maxage=1800, stale-while-revalidate=3600',
  'X-Content-Type-Options': 'nosniff',
};

function response(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cacheHeaders, ...headers } });
}

async function fetchSteam(url: string, signal: AbortSignal): Promise<Response> {
  const result = await fetch(url, { headers: steamHeaders, signal });
  if (!result.ok) {
    const error = new Error(`Steam returned HTTP ${result.status}`) as Error & { status?: number; retryAfter?: string };
    error.status = result.status;
    error.retryAfter = result.headers.get('Retry-After') ?? undefined;
    throw error;
  }
  return result;
}

function readAttribute(attributes: string, name: string): string | undefined {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`\\b${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attributes);
  return match?.[1] ?? match?.[2] ?? match?.[3];
}

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)));
}

function extractClassContent(html: string, className: string): string | undefined {
  const escaped = className.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`<[^>]+class="[^"]*\\b${escaped}\\b[^"]*"[^>]*>([\\s\\S]*?)<\\/[^>]+>`, 'i').exec(html);
  return match?.[1]?.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseSearchResults(html: string, now: number): SearchCandidate[] {
  const results: SearchCandidate[] = [];
  const rows = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;

  while ((match = rows.exec(html)) !== null) {
    const attributes = match[1];
    const body = match[2];

    if (!/\bsearch_result_row\b/i.test(readAttribute(attributes, 'class') ?? '')) continue;

    const rawId = readAttribute(attributes, 'data-ds-appid');
    const id = rawId && /^\d+$/.test(rawId) ? Number(rawId) : NaN;
    if (!Number.isSafeInteger(id) || id <= 0) continue;

    const title = extractClassContent(body, 'title');
    const rawDate = extractClassContent(body, 'search_released');
    const date = rawDate ? Date.parse(rawDate) : NaN;
    if (!title || !Number.isFinite(date) || date > now || now - date > 30 * DAY_MS) continue;

    const priceBlock = /<[^>]*class="[^"]*search_price_discount_combined[^"]*"[^>]*>/i.exec(body)?.[0] ?? '';
    const rawPrice = readAttribute(priceBlock, 'data-price-final');
    if (rawPrice !== '0') continue;

    const imageTag = /<img\b([^>]*)>/i.exec(body)?.[1] ?? '';
    const rawImage = readAttribute(imageTag, 'src');
    let image: string | undefined;
    try {
      const parsed = rawImage ? new URL(rawImage) : undefined;
      if (parsed?.protocol === 'https:' &&
          (parsed.hostname === 'shared.fastly.steamstatic.com' ||
           parsed.hostname === 'shared.akamai.steamstatic.com' ||
           parsed.hostname === 'cdn.akamai.steamstatic.com' ||
           parsed.hostname === 'steamcdn-a.akamaihd.net')) {
        image = parsed.href;
      }
    } catch { /* Ignore unsafe or malformed artwork URLs. */ }

    results.push({
      id,
      name: decodeHtml(title),
      header_image: image,
      final_price: 0,
      releaseDate: new Date(date).toISOString(),
    });
  }

  return results;
}

async function mapConcurrent<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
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

function steamFailure(error: unknown): Response {
  const status = typeof error === 'object' && error && 'status' in error ? Number(error.status) : undefined;
  const retryAfter = typeof error === 'object' && error && 'retryAfter' in error && typeof error.retryAfter === 'string'
    ? error.retryAfter
    : undefined;

  return response(status === 429 ? 429 : 502, {
    error: status === 429
      ? 'Steam is rate limiting release checks.'
      : 'Steam release data is temporarily unavailable.',
  }, {
    'Cache-Control': 'no-store',
    ...(retryAfter ? { 'Retry-After': retryAfter } : {}),
  });
}

export default async function handler(_request: Request): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error('Steam request timed out')), REQUEST_TIMEOUT_MS);

  try {
    const checkedAt = Date.now();
    const cutoff = checkedAt - 30 * DAY_MS;
    const seen = new Set<number>();
    const candidates: SearchCandidate[] = [];

    for (let page = 0; page < MAX_SEARCH_PAGES && candidates.length < MAX_DETAIL_CHECKS; page += 1) {
      const start = page * 50;
      const url = `https://store.steampowered.com/search/results/?query&start=${start}&count=50&sort_by=Released_DESC&maxprice=free&category1=998&infinite=1`;
      const searchResponse = await fetchSteam(url, controller.signal);
      const searchData = await searchResponse.json() as { results_html?: unknown };
      if (typeof searchData?.results_html !== 'string') {
        throw new Error('Steam search returned an unexpected response format');
      }
      const pageItems = parseSearchResults(searchData.results_html, checkedAt);

      for (const item of pageItems) {
        const id = Number(item.id);
        if (seen.has(id)) continue;
        seen.add(id);
        candidates.push(item);
      }

      const pageDates = pageItems
        .map(item => Date.parse(item.releaseDate))
        .filter(Number.isFinite);

      if (pageDates.length > 0 && Math.min(...pageDates) < cutoff) break;
      if (pageItems.length === 0) break;
    }

    const items = candidates.slice(0, MAX_DETAIL_CHECKS);
    let failedChecks = 0;

    const releases = (await mapConcurrent(items, DETAIL_CONCURRENCY, async item => {
      try {
        const appId = Number(item.id);
        const detailResponse = await fetchSteam(
          `https://store.steampowered.com/api/appdetails?appids=${appId}&cc=US&l=en`,
          controller.signal,
        );
        const envelope = await detailResponse.json() as SteamDetailsEnvelope;
        const entry = envelope?.[String(appId)];

        return entry?.success
          ? eligibleSteamRelease(item, entry.data, checkedAt, 30)
          : undefined;
      } catch (error) {
        if (typeof error === 'object' && error && 'status' in error && Number(error.status) === 429) {
          controller.abort(new Error('Steam rate limited the release check'));
          throw error;
        }
        if (controller.signal.aborted) throw error;
        failedChecks += 1;
        return undefined;
      }
    })).filter((release): release is SteamRelease => release !== undefined);

    if (items.length > 0 && failedChecks === items.length) {
      throw new Error('Steam app details could not be checked');
    }

    releases.sort((left, right) => Date.parse(right.releaseDate) - Date.parse(left.releaseDate));
    return response(200, {
      releases,
      checkedAt,
      candidatesChecked: items.length,
    });
  } catch (error) {
    return steamFailure(error);
  } finally {
    clearTimeout(timeout);
  }
}
