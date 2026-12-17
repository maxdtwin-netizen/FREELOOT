import { beforeEach, describe, expect, it } from 'vitest';
import type { Offer } from '../src/api';
import { groupDuplicateOffers } from '../src/offerDiscovery';
import {
  captureNewFreeOffers, clearPersonalData, emptyPersonalData, loadPersonalData, matchesSavedGame,
  recordObservedPrices, recordSentNotifications, savePersonalData, snapshotGame, toggleSavedGame, unseenNotifications,
} from '../src/personalization';

const gameOffer = (extra: Partial<Offer> = {}): Offer => ({
  id: 'gp-1', title: 'Star Quest', description: 'Game', url: 'https://offers.test/gp', source: 'GamerPower',
  category: 'Game', platforms: ['PC'], checkedAt: 100, ...extra,
});
const dealOffer = (extra: Partial<Offer> = {}): Offer => ({
  id: 'cs-1', title: 'Star Quest', description: '', url: 'https://www.cheapshark.com/redirect?dealID=1', source: 'CheapShark',
  category: 'Deal', platforms: ['PC'], checkedAt: 100, storeId: '1', storeName: 'Steam', currency: 'USD', salePriceValue: 20, isOnSale: true, ...extra,
});
const groupFor = (offer: Offer) => groupDuplicateOffers([offer])[0];

beforeEach(() => window.localStorage.clear());

describe('local personalization data', () => {
  it('adds wishlist entries once, removes them, and persists across reloads', () => {
    const group = groupFor(gameOffer());
    let data = emptyPersonalData();
    data.wishlist = toggleSavedGame(data.wishlist, group);
    data.wishlist = toggleSavedGame(data.wishlist, group);
    expect(data.wishlist).toHaveLength(0);
    data.wishlist = toggleSavedGame(data.wishlist, group);
    expect(data.wishlist).toHaveLength(1);
    expect(savePersonalData(data)).toBe(true);
    expect(loadPersonalData().wishlist).toEqual(data.wishlist);
    data.wishlist = toggleSavedGame(data.wishlist, group);
    expect(data.wishlist).toHaveLength(0);
  });

  it('follows and unfollows by the same conservative game key used by offer grouping', () => {
    const group = groupFor(gameOffer());
    const otherEdition = groupFor(gameOffer({ id: 'gp-2', title: 'Star Quest Deluxe Edition' }));
    let followed = toggleSavedGame([], group);
    expect(matchesSavedGame(followed[0], [group, otherEdition])).toBe(group);
    expect(matchesSavedGame(followed[0], [otherEdition])).toBeUndefined();
    followed = toggleSavedGame(followed, group);
    expect(followed).toHaveLength(0);
  });

  it('keeps saved identity across provider metadata arriving later while respecting conflicting IDs', () => {
    const initial = groupFor(gameOffer());
    const saved = toggleSavedGame([], initial);
    const enriched = groupFor(dealOffer({ title: 'Star Quest', providerGameId: '42', steamAppId: 'steam-42' }));
    expect(enriched.key).not.toBe(initial.key);
    expect(matchesSavedGame(saved[0], [enriched])).toBe(enriched);
    const conflicting = groupFor(dealOffer({ title: 'Star Quest', providerGameId: '99', steamAppId: 'steam-99' }));
    expect(matchesSavedGame(snapshotGame(enriched), [conflicting])).toBeUndefined();
    expect(toggleSavedGame(saved, enriched)).toHaveLength(0);
  });

  it('records fetched prices and detects a decrease only within the same game, store and currency', () => {
    const original = groupFor(dealOffer());
    const first = recordObservedPrices([], [original], 1000);
    expect(first.drops).toHaveLength(0);
    const cheaper = groupFor(dealOffer({ checkedAt: 2000, salePriceValue: 15 }));
    const reduced = recordObservedPrices(first.history, [cheaper], 2000);
    expect(reduced.drops).toHaveLength(1);
    expect(reduced.drops[0].body).toContain('USD 20.00');
    expect(reduced.drops[0].body).toContain('USD 15.00');
    expect(recordObservedPrices(first.history, [groupFor(dealOffer({ storeId: '2', salePriceValue: 10 }))], 2000).drops).toHaveLength(0);
    expect(recordObservedPrices(first.history, [groupFor(dealOffer({ currency: 'EUR', salePriceValue: 10 }))], 2000).drops).toHaveLength(0);
    expect(recordObservedPrices(first.history, [groupFor(dealOffer({ title: 'Star Quest Deluxe Edition', salePriceValue: 10 }))], 2000).drops).toHaveLength(0);
    expect(recordObservedPrices(first.history, [groupFor(dealOffer({ providerGameId: 'other-game', salePriceValue: 10 }))], 2000).drops).toHaveLength(0);
  });

  it('retains at most ten observations per offer series and ignores duplicate fetch timestamps', () => {
    const group = groupFor(dealOffer());
    let history = [] as ReturnType<typeof recordObservedPrices>['history'];
    for (let index = 1; index <= 12; index += 1) history = recordObservedPrices(history, [group], index * 1000).history;
    expect(history).toHaveLength(10);
    expect(history[0].observedAt).toBe(3000);
    expect(recordObservedPrices(history, [group], 12000).changed).toBe(false);
  });

  it('baselines free offers, then emits one event when a followed game gets a new free offer', () => {
    const group = groupFor(gameOffer());
    const saved = [snapshotGame(group)];
    const baseline = captureNewFreeOffers({}, saved, [group]);
    expect(baseline.events).toHaveLength(0);
    const next = captureNewFreeOffers(baseline.known, saved, [group]);
    expect(next.events).toHaveLength(0);
    const newOffer = groupDuplicateOffers([gameOffer(), gameOffer({ id: 'gp-2', title: 'Star Quest', url: 'https://offers.test/gp2' })])[0];
    const events = captureNewFreeOffers(baseline.known, saved, [newOffer]);
    expect(events.events).toHaveLength(1);
    expect(events.events[0].id).toBe('free:star quest:title:gp-2');
    const sent = recordSentNotifications([], events.events);
    expect(unseenNotifications(events.events, sent)).toHaveLength(0);
    expect(unseenNotifications(events.events, [])).toHaveLength(1);
  });

  it('loads malformed local data safely and clears saved FREELOOT data', () => {
    window.localStorage.setItem('freeloot.personalization.v1', '{bad json');
    expect(loadPersonalData()).toEqual(emptyPersonalData());
    savePersonalData({ ...emptyPersonalData(), wishlist: [snapshotGame(groupFor(gameOffer()))] });
    expect(loadPersonalData().wishlist).toHaveLength(1);
    expect(clearPersonalData()).toBe(true);
    expect(window.localStorage.getItem('freeloot.personalization.v1')).toBeNull();
  });

  it('treats blocked browser storage as a recoverable failure', () => {
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } } as unknown as Storage;
    expect(loadPersonalData(blocked)).toEqual(emptyPersonalData());
    expect(savePersonalData(emptyPersonalData(), blocked)).toBe(false);
    expect(clearPersonalData(blocked)).toBe(false);
  });
});

