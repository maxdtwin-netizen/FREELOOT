export type SteamRelease = {
  appId: number;
  title: string;
  kind: 'Free to Play' | 'Free Promotion' | 'Free Weekend' | 'Demo' | 'Playtest' | 'Free DLC';
  releaseDate: string;
  promotionEndsAt?: string;
  genres: string[];
  description?: string;
  image?: string;
  steamUrl: string;
};

export type SteamReleaseWindow = 7 | 30;
const releaseKinds: SteamRelease['kind'][] = ['Free to Play', 'Free Promotion', 'Free Weekend', 'Demo', 'Playtest', 'Free DLC'];

export class SteamReleaseRequestError extends Error {
  constructor(message: string, public readonly status?: number, public readonly retryAfterMs?: number) {
    super(message);
    this.name = 'SteamReleaseRequestError';
  }
}

export type SteamFeaturedItem = { id?: unknown; name?: unknown; header_image?: unknown; large_capsule_image?: unknown; final_price?: unknown; original_price?: unknown; discount_expiration?: unknown };
export type SteamAppDetails = {
  type?: unknown;
  name?: unknown;
  is_free?: unknown;
  release_date?: { date?: unknown; coming_soon?: unknown };
  genres?: Array<{ description?: unknown }>;
  categories?: Array<{ description?: unknown }>;
  short_description?: unknown;
  header_image?: unknown;
  fullgame?: unknown;
  price_overview?: { final?: unknown; initial?: unknown; discount_expiration?: unknown };
};
type SteamAppDetailsResponse = { success: boolean; data?: SteamAppDetails };

const playtestTerms = /\bplay[ -]?test\b/i;
const freeWeekendTerms = /\bfree[ -]?weekend\b|\bweekend\s+(?:access|free)\b/i;

function parseReleaseDate(value: unknown): number | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function safeSteamImage(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && (url.hostname === 'shared.akamai.steamstatic.com' || url.hostname === 'cdn.akamai.steamstatic.com' || url.hostname === 'steamcdn-a.akamaihd.net') ? url.href : undefined;
  } catch { return undefined; }
}

function plainText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
  return text || undefined;
}

export function eligibleSteamRelease(item: SteamFeaturedItem, details: SteamAppDetails | null | undefined, now = Date.now(), days: SteamReleaseWindow = 30): SteamRelease | undefined {
  const appId = typeof item.id === 'number' ? item.id : typeof item.id === 'string' && /^\d+$/.test(item.id) ? Number(item.id) : NaN;
  if (!Number.isSafeInteger(appId) || appId <= 0 || !details || !['game', 'demo', 'dlc'].includes(String(details.type)) || details.release_date?.coming_soon === true) return undefined;

  const title = typeof details.name === 'string' && details.name.trim() ? details.name.trim() : typeof item.name === 'string' ? item.name.trim() : '';
  if (!title) return undefined;
  const description = plainText(details.short_description);
  const genreText = (details.genres ?? []).map(genre => typeof genre.description === 'string' ? genre.description : '').join(' ');
  const categoryNames = (details.categories ?? []).map(category => typeof category.description === 'string' ? category.description : '').join(' ');
  const evidence = `${title} ${description ?? ''} ${categoryNames}`;
  const originalPrice = typeof item.original_price === 'number' ? item.original_price : typeof details.price_overview?.initial === 'number' ? details.price_overview.initial : undefined;
  const finalPrice = typeof item.final_price === 'number' ? item.final_price : typeof details.price_overview?.final === 'number' ? details.price_overview.final : undefined;
  const currentlyFree = details.is_free === true || finalPrice === 0;
  const paidZeroPrice = finalPrice === 0 && typeof originalPrice === 'number' && originalPrice > 0;
  if (details.is_free === true && typeof originalPrice === 'number' && originalPrice > 0 && finalPrice !== 0) return undefined;
  if (!currentlyFree || (details.is_free !== true && !paidZeroPrice)) return undefined;

  let kind: SteamRelease['kind'];
  if (details.type === 'dlc') kind = 'Free DLC';
  else if (details.type === 'demo' || /\bdemo\b/i.test(categoryNames)) kind = 'Demo';
  else if (playtestTerms.test(evidence)) kind = 'Playtest';
  else if (freeWeekendTerms.test(evidence)) kind = 'Free Weekend';
  else if (paidZeroPrice || details.is_free !== true) kind = 'Free Promotion';
  else if (details.type === 'game' && details.is_free === true && !details.fullgame && !/\bdemo\b/i.test(genreText)) kind = 'Free to Play';
  else return undefined;

  const releaseTime = parseReleaseDate(details.release_date?.date);
  const windowMs = days * 24 * 60 * 60 * 1000;
  if (releaseTime === undefined || releaseTime > now || now - releaseTime > windowMs) return undefined;

  const rawPromotionEnd = item.discount_expiration ?? details.price_overview?.discount_expiration;
  const promotionEndSeconds = typeof rawPromotionEnd === 'number' ? rawPromotionEnd : typeof rawPromotionEnd === 'string' && /^\d+$/.test(rawPromotionEnd) ? Number(rawPromotionEnd) : NaN;
  const promotionEndMs = promotionEndSeconds * 1000;
  if (kind !== 'Free to Play' && Number.isFinite(promotionEndMs) && promotionEndMs <= now) return undefined;
  return {
    appId,
    title,
    kind,
    releaseDate: new Date(releaseTime).toISOString(),
    promotionEndsAt: Number.isFinite(promotionEndMs) && promotionEndMs > now ? new Date(promotionEndMs).toISOString() : undefined,
    genres: (details.genres ?? []).map(genre => typeof genre.description === 'string' ? genre.description.trim() : '').filter(Boolean),
    description: description?.slice(0, 360),
    image: safeSteamImage(details.header_image) ?? safeSteamImage(item.header_image) ?? safeSteamImage(item.large_capsule_image),
    steamUrl: `https://store.steampowered.com/app/${appId}/`,
  };
}

export function normalizeSteamReleases(items: SteamFeaturedItem[], appDetails: Record<string, SteamAppDetails | SteamAppDetailsResponse>, now = Date.now(), days: SteamReleaseWindow = 30): SteamRelease[] {
  const seen = new Set<number>();
  const releases: SteamRelease[] = [];
  for (const item of items) {
    const id = typeof item.id === 'number' ? item.id : typeof item.id === 'string' ? Number(item.id) : NaN;
    if (!Number.isSafeInteger(id) || seen.has(id)) continue;
    seen.add(id);
    const response = appDetails[String(id)];
    let details: SteamAppDetails | undefined;
    if (response) details = 'success' in response ? (response.success ? response.data : undefined) : response;
    const eligible = eligibleSteamRelease(item, details, now, days);
    if (eligible) releases.push(eligible);
  }
  return releases.sort((left, right) => Date.parse(right.releaseDate) - Date.parse(left.releaseDate));
}

function retryDelay(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

function safeStoreUrl(value: unknown, appId: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'store.steampowered.com' && url.pathname.startsWith(`/app/${appId}/`) ? url.href : undefined;
  } catch { return undefined; }
}

function sanitizeSteamRelease(value: unknown): SteamRelease | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const appId = raw.appId;
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const releaseDate = parseReleaseDate(raw.releaseDate);
  const steamUrl = typeof appId === 'number' && Number.isSafeInteger(appId) ? safeStoreUrl(raw.steamUrl, appId) : undefined;
  if (typeof appId !== 'number' || !Number.isSafeInteger(appId) || appId <= 0 || !title || !releaseKinds.includes(raw.kind as SteamRelease['kind']) || releaseDate === undefined || !steamUrl || !Array.isArray(raw.genres)) return undefined;
  const promotionEnd = parseReleaseDate(raw.promotionEndsAt);
  return {
    appId,
    title,
    kind: raw.kind as SteamRelease['kind'],
    releaseDate: new Date(releaseDate).toISOString(),
    promotionEndsAt: promotionEnd === undefined ? undefined : new Date(promotionEnd).toISOString(),
    genres: raw.genres.filter((genre): genre is string => typeof genre === 'string' && genre.trim().length > 0).map(genre => genre.trim()),
    description: typeof raw.description === 'string' ? raw.description.slice(0, 360) : undefined,
    image: safeSteamImage(raw.image),
    steamUrl,
  };
}

export async function fetchSteamReleases(signal?: AbortSignal): Promise<{ releases: SteamRelease[]; checkedAt: number }> {
  let response: Response;
  try { response = await fetch('/.netlify/functions/steam-free-releases', { signal, headers: { Accept: 'application/json' } }); }
  catch (error) {
    if (signal?.aborted) throw error;
    throw new SteamReleaseRequestError('Steam releases could not be reached.');
  }
  if (!response.ok) {
    throw new SteamReleaseRequestError(response.status === 429 ? 'Steam is rate limiting release checks.' : `Steam releases returned HTTP ${response.status}.`, response.status, retryDelay(response.headers.get('Retry-After')));
  }
  let payload: unknown;
  try { payload = await response.json(); } catch { throw new SteamReleaseRequestError('Steam releases returned invalid JSON.', response.status); }
  if (!payload || typeof payload !== 'object' || !Array.isArray((payload as { releases?: unknown }).releases)) throw new SteamReleaseRequestError('Steam releases returned an unexpected response.', response.status);
  const raw = payload as { releases: unknown[]; checkedAt?: unknown };
  const seen = new Set<number>();
  const releases = raw.releases.map(sanitizeSteamRelease).filter((release): release is SteamRelease => {
    if (!release || seen.has(release.appId)) return false;
    seen.add(release.appId);
    return true;
  });
  return { releases, checkedAt: typeof raw.checkedAt === 'number' && Number.isFinite(raw.checkedAt) ? raw.checkedAt : Date.now() };
}

export function filterSteamReleases(releases: SteamRelease[], days: SteamReleaseWindow, now = Date.now()): SteamRelease[] {
  const cutoff = now - days * 24 * 60 * 60 * 1000;
  return releases.filter(release => {
    const time = parseReleaseDate(release.releaseDate);
    const promotionEnd = release.promotionEndsAt ? parseReleaseDate(release.promotionEndsAt) : undefined;
    return time !== undefined && time <= now && time >= cutoff && (promotionEnd === undefined || promotionEnd > now);
  }).sort((left, right) => Date.parse(right.releaseDate) - Date.parse(left.releaseDate));
}
