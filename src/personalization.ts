import type { Offer } from './api';
import { classifyOffer, type OfferGroup } from './offerDiscovery';

export const PERSONAL_DATA_KEY = 'freeloot.personalization.v1';
const MAX_OBSERVATIONS_PER_SERIES = 10;
const MAX_TOTAL_OBSERVATIONS = 1000;
const MAX_SENT_EVENTS = 200;

export type SavedGame = { gameKey: string; titleKey: string; title: string; image?: string; offerType: string; steamAppIds?: string[]; providerGameIds?: string[] };
export type PriceObservation = {
  seriesKey: string; gameKey: string; title: string; offerId: string; storeId: string; storeName: string;
  currency: string; price: number; observedAt: number;
};
export type LocalPersonalData = {
  wishlist: SavedGame[];
  followed: SavedGame[];
  notificationsEnabled: boolean;
  priceObservations: PriceObservation[];
  knownFreeOfferIds: Record<string, string[]>;
  sentNotificationIds: string[];
};
export type LocalNotification = { id: string; title: string; body: string; gameKey?: string };

export const emptyPersonalData = (): LocalPersonalData => ({
  wishlist: [], followed: [], notificationsEnabled: false, priceObservations: [], knownFreeOfferIds: {}, sentNotificationIds: [],
});

function getStorage(storage?: Storage): Storage | undefined {
  if (storage) return storage;
  try { return typeof window === 'undefined' ? undefined : window.localStorage; } catch { return undefined; }
}
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function validSavedGames(value: unknown): SavedGame[] {
  if (!Array.isArray(value)) return [];
  const found = new Set<string>();
  return value.flatMap(item => {
    if (!isRecord(item) || !isString(item.gameKey) || !isString(item.titleKey) || !isString(item.title) || !isString(item.offerType)) return [];
    if (found.has(item.gameKey)) return [];
    found.add(item.gameKey);
    return [{ gameKey: item.gameKey, titleKey: item.titleKey, title: item.title, image: isString(item.image) ? item.image : undefined, offerType: item.offerType,
      steamAppIds: Array.isArray(item.steamAppIds) ? [...new Set(item.steamAppIds.filter(isString))].slice(-10) : undefined,
      providerGameIds: Array.isArray(item.providerGameIds) ? [...new Set(item.providerGameIds.filter(isString))].slice(-10) : undefined }];
  });
}

function validObservations(value: unknown): PriceObservation[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is PriceObservation => isRecord(item) && isString(item.seriesKey) && isString(item.gameKey)
    && isString(item.title) && isString(item.offerId) && isString(item.storeId) && isString(item.storeName)
    && isString(item.currency) && finite(item.price) && item.price >= 0 && finite(item.observedAt))
    .slice(-MAX_TOTAL_OBSERVATIONS);
}

function validKnownIds(value: unknown): Record<string, string[]> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([key, ids]) => isString(key) && Array.isArray(ids))
    .slice(-100).map(([key, ids]) => [key, [...new Set((ids as unknown[]).filter(isString))].slice(-100)]));
}

export function loadPersonalData(storage?: Storage): LocalPersonalData {
  try {
    const raw = getStorage(storage)?.getItem(PERSONAL_DATA_KEY);
    if (!raw) return emptyPersonalData();
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || value.version !== 1) return emptyPersonalData();
    return {
      wishlist: validSavedGames(value.wishlist), followed: validSavedGames(value.followed),
      notificationsEnabled: value.notificationsEnabled === true,
      priceObservations: validObservations(value.priceObservations),
      knownFreeOfferIds: validKnownIds(value.knownFreeOfferIds),
      sentNotificationIds: Array.isArray(value.sentNotificationIds) ? [...new Set(value.sentNotificationIds.filter(isString))].slice(-MAX_SENT_EVENTS) : [],
    };
  } catch { return emptyPersonalData(); }
}

export function savePersonalData(data: LocalPersonalData, storage?: Storage): boolean {
  try {
    const target = getStorage(storage);
    if (!target) return false;
    target.setItem(PERSONAL_DATA_KEY, JSON.stringify({ version: 1, ...data }));
    return true;
  } catch { return false; }
}

export function clearPersonalData(storage?: Storage): boolean {
  try {
    const target = getStorage(storage);
    if (!target) return false;
    target.removeItem(PERSONAL_DATA_KEY);
    return true;
  } catch { return false; }
}

export function snapshotGame(group: OfferGroup): SavedGame {
  const image = group.primary.image || group.offers.find(offer => offer.image)?.image;
  return { gameKey: group.key, titleKey: group.titleKey, title: group.primary.title, image, offerType: classifyOffer(group.primary),
    steamAppIds: [...new Set(group.offers.flatMap(offer => offer.steamAppId ? [offer.steamAppId] : []))],
    providerGameIds: [...new Set(group.offers.flatMap(offer => offer.providerGameId ? [offer.providerGameId] : []))] };
}

export function toggleSavedGame(entries: SavedGame[], group: OfferGroup): SavedGame[] {
  const snapshot = snapshotGame(group);
  return entries.some(entry => Boolean(matchesSavedGame(entry, [group])))
    ? entries.filter(entry => !matchesSavedGame(entry, [group])) : [snapshot, ...entries];
}

export function matchesSavedGame(entry: SavedGame, groups: OfferGroup[]): OfferGroup | undefined {
  // Provider IDs may arrive after an initial provider fetch changes a group's key.
  // Exact normalized title plus non-conflicting IDs preserves the same conservative matching policy.
  return groups.find(group => {
    if (group.titleKey !== entry.titleKey) return false;
    const savedSteam = entry.steamAppIds ?? [];
    const savedGames = entry.providerGameIds ?? [];
    const currentSteam = group.offers.flatMap(offer => offer.steamAppId ? [offer.steamAppId] : []);
    const currentGames = group.offers.flatMap(offer => offer.providerGameId ? [offer.providerGameId] : []);
    return !(savedSteam.length && currentSteam.length && !savedSteam.some(id => currentSteam.includes(id)))
      && !(savedGames.length && currentGames.length && !savedGames.some(id => currentGames.includes(id)));
  });
}

export function priceSeriesKey(gameKey: string, offer: Offer): string | undefined {
  if (offer.source !== 'CheapShark' || !offer.storeId || !offer.currency || offer.salePriceValue === undefined || !Number.isFinite(offer.salePriceValue)) return undefined;
  const identity = offer.providerGameId ? `cs-game:${offer.providerGameId}` : offer.steamAppId ? `steam:${offer.steamAppId}` : gameKey;
  return `${identity}|store:${offer.storeId}|currency:${offer.currency.toUpperCase()}`;
}

export function recordObservedPrices(history: PriceObservation[], groups: OfferGroup[], observedAt: number): {
  history: PriceObservation[]; drops: LocalNotification[]; changed: boolean;
} {
  let next = history;
  let changed = false;
  const drops: LocalNotification[] = [];
  for (const group of groups) {
    for (const offer of group.offers) {
      const seriesKey = priceSeriesKey(group.key, offer);
      const price = offer.salePriceValue;
      if (!seriesKey || price === undefined || price < 0) continue;
      const series = next.filter(item => item.seriesKey === seriesKey).sort((a, b) => a.observedAt - b.observedAt);
      const previous = series[series.length - 1];
      if (previous && observedAt <= previous.observedAt) continue;
      const observation: PriceObservation = {
        seriesKey, gameKey: group.key, title: group.primary.title, offerId: offer.id,
        storeId: offer.storeId!, storeName: offer.storeName || `Store ${offer.storeId}`,
        currency: offer.currency!, price, observedAt,
      };
      next = [...next, observation];
      const refreshedSeries = next.filter(item => item.seriesKey === seriesKey).sort((a, b) => a.observedAt - b.observedAt);
      if (previous && price < previous.price) drops.push({
      id: `price:${seriesKey}:${observedAt}:${price}`, gameKey: group.key,
        title: 'Price drop observed', body: `${observation.title} at ${observation.storeName} fell from ${previous.currency} ${previous.price.toFixed(2)} to ${observation.currency} ${price.toFixed(2)}.`,
      });
      const kept = refreshedSeries.slice(-MAX_OBSERVATIONS_PER_SERIES);
      const other = next.filter(item => item.seriesKey !== seriesKey);
      next = [...other, ...kept].sort((a, b) => a.observedAt - b.observedAt).slice(-MAX_TOTAL_OBSERVATIONS);
      changed = true;
    }
  }
  return { history: next, drops, changed };
}

export function previousRecordedPrice(history: PriceObservation[], gameKey: string, offer: Offer): PriceObservation | undefined {
  const seriesKey = priceSeriesKey(gameKey, offer);
  if (!seriesKey || offer.salePriceValue === undefined) return undefined;
  const series = history.filter(item => item.seriesKey === seriesKey).sort((a, b) => a.observedAt - b.observedAt);
  const latest = series[series.length - 1];
  const previous = series[series.length - 2];
  return latest?.observedAt === offer.checkedAt && latest.price === offer.salePriceValue && previous && latest.price < previous.price ? previous : undefined;
}

export function captureNewFreeOffers(known: Record<string, string[]>, followed: SavedGame[], groups: OfferGroup[]): {
  known: Record<string, string[]>; events: LocalNotification[]; changed: boolean;
} {
  const next = { ...known };
  const events: LocalNotification[] = [];
  let changed = false;
  for (const game of followed) {
    const group = matchesSavedGame(game, groups);
    const currentIds = group?.offers.filter(offer => ['Free Game', 'Giveaway'].includes(classifyOffer(offer))).map(offer => offer.id) ?? [];
    const prior = next[game.gameKey];
    if (!prior) {
      next[game.gameKey] = [...new Set(currentIds)].slice(-100);
      changed = true;
      continue;
    }
    const previousIds = new Set(prior);
    for (const id of currentIds) if (!previousIds.has(id)) events.push({
      id: `free:${game.gameKey}:${id}`, gameKey: game.gameKey,
      title: 'A followed game is free', body: `${game.title} has a new free offer from ${group?.offers.find(offer => offer.id === id)?.source ?? 'a provider'}.`,
    });
    const merged = [...new Set([...prior, ...currentIds])].slice(-100);
    if (merged.length !== prior.length || merged.some((id, index) => id !== prior[index])) { next[game.gameKey] = merged; changed = true; }
  }
  return { known: next, events, changed };
}

export function unseenNotifications(events: LocalNotification[], sentIds: string[]): LocalNotification[] {
  const sent = new Set(sentIds);
  return events.filter(event => !sent.has(event.id));
}

export function recordSentNotifications(sentIds: string[], events: LocalNotification[]): string[] {
  return [...new Set([...sentIds, ...events.map(event => event.id)])].slice(-MAX_SENT_EVENTS);
}
