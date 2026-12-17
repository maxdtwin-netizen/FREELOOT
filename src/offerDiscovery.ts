import type { Offer } from './api';

export type OfferType = 'Free Game' | 'Free Promotion' | 'Giveaway' | 'Discount' | 'DLC / In-game content' | 'Free weekend / access promotion' | 'Other';
export type DiscoverySection = 'Free Game' | 'Giveaway' | 'Free Promotions' | 'Best Deals';
export type OfferGroup = { key: string; offers: Offer[]; primary: Offer; titleKey: string };

const freeToKeep = /\bfree(?: game)? to keep(?: (?:forever|permanently))?\b|\bkeep(?: it)? forever\b|\bpermanent(?:ly)? own(?:ed)?\b|\bpermanent copy\b/i;
const accessPromotion = /\bfree weekend\b|\bplaytest\b|\bbeta (?:access|key|weekend)\b|\bfree beta\b|\blimited[- ]time access\b/i;

export function classifyOffer(offer: Offer): OfferType {
  if (offer.source === 'Epic Games Store') return 'Free Promotion';
  if (offer.source === 'CheapShark') {
    if (offer.salePriceValue === 0 && (offer.normalPriceValue ?? 0) > 0) return 'Giveaway';
    if ((offer.salePriceValue !== undefined && offer.normalPriceValue !== undefined && offer.salePriceValue < offer.normalPriceValue)
      || (offer.isOnSale === true && offer.salePriceValue !== undefined)) return 'Discount';
    return 'Other';
  }

  const providerType = offer.category.trim().toLowerCase();
  if (/\b(dlc|loot|in.game item|in.game content)\b/.test(providerType)) return 'DLC / In-game content';
  if (providerType === 'beta' || accessPromotion.test(`${offer.title} ${offer.description}`)) return 'Free weekend / access promotion';
  if (providerType === 'game' && freeToKeep.test(`${offer.title} ${offer.description}`)) return 'Free Game';
  // GamerPower's endpoint returns giveaways; a type of Game establishes the offered
  // item is a game, not whether the claimed license is permanently retained.
  if (providerType === 'game' || providerType === 'early access' || providerType.includes('giveaway')) return 'Giveaway';
  return 'Other';
}

/** Remove only provider/promotion suffixes; edition and subtitle words remain identity-significant. */
export function normalizeGameTitle(value: string): string {
  return value.normalize('NFKC')
    .replace(/\s*[-–—:|]?\s*(?:(?:free\s+)?(?:steam|epic(?: games store)?|gog|itch\.io)\s+)?(?:game\s+)?key\s+giveaways?\s*$/i, '')
    .replace(/\s*[-–—:|]?\s*giveaways?\s*$/i, '')
    .replace(/\s*[([]\s*(?:steam|epic(?: games store)?|gog|itch\.io|pc)\s*[)\]]\s*$/i, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function identityConflict(a: Offer, b: Offer): boolean {
  if (a.steamAppId && b.steamAppId && a.steamAppId !== b.steamAppId) return true;
  if (a.source === 'CheapShark' && b.source === 'CheapShark' && a.providerGameId && b.providerGameId && a.providerGameId !== b.providerGameId) return true;
  const aType = classifyOffer(a);
  const bType = classifyOffer(b);
  const aProtected = aType === 'DLC / In-game content' || aType === 'Free weekend / access promotion';
  const bProtected = bType === 'DLC / In-game content' || bType === 'Free weekend / access promotion';
  return aProtected !== bProtected || (aProtected && aType !== bType);
}

function primaryScore(offer: Offer): number {
  switch (classifyOffer(offer)) {
    case 'Free Game': return 0;
    case 'Free Promotion': return 1;
    case 'Giveaway': return 2;
    case 'Free weekend / access promotion': return 3;
    case 'DLC / In-game content': return 4;
    case 'Discount': return 5;
    default: return 6;
  }
}

export function choosePrimary(offers: Offer[]): Offer {
  return [...offers].sort((a, b) => primaryScore(a) - primaryScore(b)
    || (classifyOffer(a) === 'Discount' ? (b.discountPercent ?? -1) - (a.discountPercent ?? -1) : 0)
    || b.checkedAt - a.checkedAt)[0];
}

/** Exact normalized-title matching is deliberately conservative; it never fuzzy-merges adjacent titles. */
export function groupDuplicateOffers(offers: Offer[]): OfferGroup[] {
  const groups: OfferGroup[] = [];
  for (const offer of offers) {
    const titleKey = normalizeGameTitle(offer.title);
    if (!titleKey) continue;
    const match = groups.find(group => group.titleKey === titleKey && group.offers.every(existing => !identityConflict(existing, offer)));
    if (match) {
      match.offers.push(offer);
      match.primary = choosePrimary(match.offers);
    } else {
      groups.push({ key: `${titleKey}:${offer.id}`, titleKey, offers: [offer], primary: offer });
    }
  }
  for (const group of groups) {
    const steamId = group.offers.find(offer => offer.steamAppId)?.steamAppId;
    const cheapSharkGameId = group.offers.find(offer => offer.providerGameId)?.providerGameId;
    const classification = classifyOffer(group.primary);
    const protectedType = classification === 'DLC / In-game content' || classification === 'Free weekend / access promotion' ? classification : '';
    group.key = `${group.titleKey}:${steamId ? `steam-${steamId}` : cheapSharkGameId ? `game-${cheapSharkGameId}` : protectedType || 'title'}`;
  }
  return groups;
}

export function filterOfferGroups(groups: OfferGroup[], options: { query: string; category: string; platform: string }): OfferGroup[] {
  const query = options.query.trim().toLowerCase();
  return groups.flatMap(group => {
    const matching = group.offers.filter(offer => {
      const type = classifyOffer(offer);
      const categoryMatches = options.category === 'All offers' || type === options.category || (options.category === 'Free Game' && type === 'Free Promotion');
      const platformMatches = options.platform === 'All platforms' || offer.platforms.some(value => value.toLowerCase().includes(options.platform.toLowerCase()));
      const textMatches = !query || `${offer.title} ${offer.description}`.toLowerCase().includes(query);
      return categoryMatches && platformMatches && textMatches;
    });
    return matching.length ? [{ ...group, offers: matching, primary: choosePrimary(matching) }] : [];
  });
}

export function groupsForSection(groups: OfferGroup[], section: DiscoverySection): OfferGroup[] {
  return groups.flatMap(group => {
    const matching = group.offers.filter(offer => {
      const type = classifyOffer(offer);
      if (section === 'Best Deals') return type === 'Discount';
      if (section === 'Free Promotions') return type === 'Free Promotion' || type === 'Giveaway' || type === 'DLC / In-game content' || type === 'Free weekend / access promotion';
      if (section === 'Free Game') return type === 'Free Game' || type === 'Free Promotion';
      return type === section;
    });
    return matching.length ? [{ ...group, offers: matching, primary: choosePrimary(matching) }] : [];
  });
}

export function sortOfferGroups(groups: OfferGroup[], sort: string): OfferGroup[] {
  return [...groups].sort((a, b) => {
    if (sort === 'Title A–Z') return a.primary.title.localeCompare(b.primary.title);
    if (sort === 'Largest discount') return (b.primary.discountPercent ?? -1) - (a.primary.discountPercent ?? -1);
    if (sort === 'Lowest price') return (a.primary.salePriceValue ?? Number.POSITIVE_INFINITY) - (b.primary.salePriceValue ?? Number.POSITIVE_INFINITY);
    return primaryScore(a.primary) - primaryScore(b.primary) || b.primary.checkedAt - a.primary.checkedAt;
  });
}
