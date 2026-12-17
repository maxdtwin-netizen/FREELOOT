import { describe, expect, it } from 'vitest';
import type { Offer } from '../src/api';
import { classifyOffer, filterOfferGroups, groupDuplicateOffers, groupsForSection, normalizeGameTitle } from '../src/offerDiscovery';

const makeOffer = (extra: Partial<Offer> & Pick<Offer, 'id' | 'title'>): Offer => ({
  description: '', url: `https://offers.test/${extra.id}`, source: 'GamerPower', category: 'Game', platforms: ['PC'], checkedAt: 1, ...extra,
});

describe('offer discovery and duplicate grouping', () => {
  it('groups exact cross-provider duplicates after title cleanup and prefers the free offer', () => {
    const giveaway = makeOffer({ id: 'gp-1', title: 'Portal 2 - Steam Key Giveaway', source: 'GamerPower', category: 'Game' });
    const discount = makeOffer({ id: 'cs-1', title: 'PORTAL 2!', source: 'CheapShark', category: 'Deal', isOnSale: true, salePriceValue: 4, normalPriceValue: 20, price: '$4.00', priceOriginal: '$20.00', discount: '80% off', discountPercent: 80 });
    const groups = groupDuplicateOffers([discount, giveaway]);
    expect(groups).toHaveLength(1);
    expect(groups[0].primary).toBe(giveaway);
    expect(groups[0].offers.map(offer => offer.url)).toEqual([discount.url, giveaway.url]);
  });

  it('does not merge similar titles or distinct editions', () => {
    const groups = groupDuplicateOffers([
      makeOffer({ id: 'one', title: 'Star Quest' }),
      makeOffer({ id: 'two', title: 'Star Quest II' }),
      makeOffer({ id: 'three', title: 'Star Quest Deluxe Edition' }),
    ]);
    expect(groups).toHaveLength(3);
  });

  it('keeps DLC and access promotions separate from a base game', () => {
    const groups = groupDuplicateOffers([
      makeOffer({ id: 'base', title: 'Moon Colony', category: 'Game' }),
      makeOffer({ id: 'dlc', title: 'Moon Colony', category: 'DLC' }),
      makeOffer({ id: 'beta', title: 'Moon Colony', category: 'Beta' }),
    ]);
    expect(groups).toHaveLength(3);
    expect(groups.map(group => classifyOffer(group.primary)).sort()).toEqual(['DLC / In-game content', 'Free weekend / access promotion', 'Giveaway']);
  });

  it('classifies only source-supported free games, giveaways, discounts, content and access promos', () => {
    expect(classifyOffer(makeOffer({ id: 'free', title: 'A Game', description: 'Free to keep forever', category: 'Game' }))).toBe('Free Game');
    expect(classifyOffer(makeOffer({ id: 'give', title: 'A Game Steam Key Giveaway', category: 'Game' }))).toBe('Giveaway');
    expect(classifyOffer(makeOffer({ id: 'loot', title: 'A Game item', category: 'Loot' }))).toBe('DLC / In-game content');
    expect(classifyOffer(makeOffer({ id: 'beta', title: 'A Game', category: 'Beta' }))).toBe('Free weekend / access promotion');
    expect(classifyOffer(makeOffer({ id: 'deal', title: 'A Game', source: 'CheapShark', category: 'Deal', salePriceValue: 3, normalPriceValue: 12, isOnSale: true }))).toBe('Discount');
    expect(classifyOffer(makeOffer({ id: 'unknown', title: 'A Game', source: 'CheapShark', category: 'Deal' }))).toBe('Other');
  });

  it('classifies realistic provider response examples without inferring permanent ownership', () => {
    const gamerPowerGame = makeOffer({ id: 'gp-ancient-evil', title: 'ANCIENT EVIL (IndieGala) Giveaway', description: 'Download ANCIENT EVIL for free via IndieGala!', category: 'Game' });
    const gamerPowerDlc = makeOffer({ id: 'gp-v-rising-dlc', title: 'V Rising - Haunted Nights Castle Pack (Steam) Giveaway', description: 'Claim the DLC for free via Steam. The base game is required.', category: 'DLC' });
    const gamerPowerPlaytest = makeOffer({ id: 'gp-playtest', title: 'Fathom Reach Playtest Steam Key Giveaway', description: 'Claim your free playtest Steam Key and join the playtest!', category: 'Early Access' });
    const cheapSharkZero = makeOffer({ id: 'cs-zero', title: 'Courier of the Dead', source: 'CheapShark', category: 'Deal', salePriceValue: 0, normalPriceValue: 6.99, isOnSale: true });
    const ambiguous = makeOffer({ id: 'gp-ambiguous', title: 'Free Game', description: 'Get this game for free today.', category: 'Game' });

    expect(classifyOffer(gamerPowerGame)).toBe('Giveaway');
    expect(classifyOffer(gamerPowerDlc)).toBe('DLC / In-game content');
    expect(classifyOffer(gamerPowerPlaytest)).toBe('Free weekend / access promotion');
    expect(classifyOffer(makeOffer({ id: 'early-access', title: 'Neon Frontier Early Access', category: 'Early Access', description: 'Claim a game key.' }))).toBe('Giveaway');
    expect(classifyOffer(cheapSharkZero)).toBe('Giveaway');
    expect(classifyOffer(ambiguous)).toBe('Giveaway');
  });

  it('only treats explicit keep-forever text on a base-game offer as a Free Game', () => {
    expect(classifyOffer(makeOffer({ id: 'permanent', title: 'Solar Drift', description: 'Free to keep forever when claimed.', category: 'Game' }))).toBe('Free Game');
    expect(classifyOffer(makeOffer({ id: 'not-permanent', title: 'Solar Drift', description: 'Claim it for free while this promotion lasts.', category: 'Game' }))).toBe('Giveaway');
    expect(classifyOffer(makeOffer({ id: 'dlc-copy', title: 'Credits Pack', description: 'The base game is currently free to keep.', category: 'DLC' }))).toBe('DLC / In-game content');
    expect(classifyOffer(makeOffer({ id: 'weekend', title: 'Solar Drift Free Weekend', category: 'Game' }))).toBe('Free weekend / access promotion');
  });

  it('does not join offers when reliable Steam identifiers conflict', () => {
    expect(groupDuplicateOffers([
      makeOffer({ id: 'cs1', title: 'Same Name', source: 'CheapShark', steamAppId: '10' }),
      makeOffer({ id: 'cs2', title: 'Same Name', source: 'CheapShark', steamAppId: '20' }),
    ])).toHaveLength(2);
  });

  it('uses CheapShark game IDs to keep same-title records with conflicting metadata apart', () => {
    expect(groupDuplicateOffers([
      makeOffer({ id: 'cs1', title: 'Same Name', source: 'CheapShark', providerGameId: '100' }),
      makeOffer({ id: 'cs2', title: 'Same Name', source: 'CheapShark', providerGameId: '200' }),
    ])).toHaveLength(2);
  });

  it('filters search and categories after deduplication and keeps empty shelves empty', () => {
    const groups = groupDuplicateOffers([
      makeOffer({ id: 'game', title: 'Portal 2', description: 'Co-op puzzle game' }),
      makeOffer({ id: 'deal', title: 'Portal 2', source: 'CheapShark', category: 'Deal', isOnSale: true, salePriceValue: 2, normalPriceValue: 10 }),
    ]);
    const filtered = filterOfferGroups(groups, { query: 'co-op', category: 'All offers', platform: 'All platforms' });
    expect(filtered).toHaveLength(1);
    expect(filtered[0].offers).toHaveLength(1);
    expect(groupsForSection(filtered, 'Free Game')).toHaveLength(0);
    expect(groupsForSection(filtered, 'Best Deals')).toHaveLength(0);
  });

  it('puts genuine game claims, free content and temporary access in Free Promotions', () => {
    const groups = groupDuplicateOffers([
      makeOffer({ id: 'give', title: 'Game One', category: 'Game' }),
      makeOffer({ id: 'dlc', title: 'Game Two Pack', category: 'DLC' }),
      makeOffer({ id: 'test', title: 'Game Three Playtest', category: 'Early Access' }),
      makeOffer({ id: 'deal', title: 'Game Four', source: 'CheapShark', category: 'Deal', isOnSale: true, salePriceValue: 4, normalPriceValue: 8 }),
    ]);
    expect(groupsForSection(groups, 'Free Promotions')).toHaveLength(3);
    expect(groupsForSection(groups, 'Giveaway')).toHaveLength(1);
    expect(groupsForSection(groups, 'Best Deals')).toHaveLength(1);
  });

  it('normalizes punctuation and spacing without deleting edition words', () => {
    expect(normalizeGameTitle('  Portal 2 — Steam Key Giveaway ')).toBe('portal 2');
    expect(normalizeGameTitle('Portal 2 Deluxe Edition')).not.toBe(normalizeGameTitle('Portal 2'));
  });
});
