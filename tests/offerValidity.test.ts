import { describe, expect, it } from 'vitest';
import type { Offer } from '../src/api';
import { isOfferAvailable, parseOfferExpiration } from '../src/offerValidity';

const now = Date.parse('2026-01-01T00:00:00Z');
const offer = (extra: Partial<Offer> = {}): Offer => ({
  id: 'offer', title: 'Offer', description: '', url: 'https://example.test', source: 'GamerPower',
  category: 'Game', platforms: ['PC'], checkedAt: now, ...extra,
});

describe('offer availability', () => {
  it('keeps offers with a future expiration and excludes past or boundary expirations', () => {
    expect(isOfferAvailable(offer({ endDate: '2026-01-01T00:00:01.000Z' }), now)).toBe(true);
    expect(isOfferAvailable(offer({ endDate: '2025-12-31T23:59:59.999Z' }), now)).toBe(false);
    expect(isOfferAvailable(offer({ endDate: '2026-01-01T00:00:00.000Z' }), now)).toBe(false);
  });

  it('keeps missing and invalid expiration dates unless explicitly inactive', () => {
    expect(isOfferAvailable(offer(), now)).toBe(true);
    expect(isOfferAvailable(offer({ endDate: 'not a date' }), now)).toBe(true);
    expect(isOfferAvailable(offer({ endDate: '2026-02-30T00:00:00Z' }), now)).toBe(true);
    expect(parseOfferExpiration('N/A')).toBeUndefined();
    expect(isOfferAvailable(offer({ endDate: 'invalid', availabilityStatus: 'Ended' }), now)).toBe(false);
  });

  it.each(['Expired', 'Ended', 'Inactive', 'Unavailable'])('excludes GamerPower status %s', status => {
    expect(isOfferAvailable(offer({ availabilityStatus: status }), now)).toBe(false);
  });

  it('excludes CheapShark deals explicitly marked not on sale', () => {
    expect(isOfferAvailable(offer({ source: 'CheapShark', isOnSale: false }), now)).toBe(false);
    expect(isOfferAvailable(offer({ source: 'CheapShark' }), now)).toBe(true);
  });

  it('parses GamerPower timestamps as UTC', () => {
    expect(parseOfferExpiration('2026-01-01 00:00:01')).toBe(now + 1000);
  });
});
