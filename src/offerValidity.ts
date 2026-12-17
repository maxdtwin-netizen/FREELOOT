import type { Offer } from './api';

/** GamerPower's end_date is YYYY-MM-DD HH:mm:ss (UTC); CheapShark has no expiry field. */
export function parseOfferExpiration(value: string | undefined): number | undefined {
  if (!value || value.trim() === '' || value.trim().toUpperCase() === 'N/A') return undefined;
  const raw = value.trim();
  // GamerPower's documented timestamp has no timezone suffix and is UTC.
  const providerDate = raw.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
  if (providerDate) {
    const [, year, month, day, hour, minute, second] = providerDate.map(Number);
    const timestamp = Date.UTC(year, month - 1, day, hour, minute, second);
    if (new Date(timestamp).toISOString().slice(0, 19) !== `${raw.replace(' ', 'T')}`) return undefined;
    return timestamp;
  }
  const calendarDate = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:T|$)/);
  if (calendarDate) {
    const [, year, month, day] = calendarDate.map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
  }
  const normalized = raw;
  const timestamp = Date.parse(normalized);
  return Number.isFinite(timestamp) ? timestamp : undefined;
}

const inactiveStatus = /\b(expired|ended|inactive|unavailable)\b/i;

export function isOfferAvailable(offer: Offer, now = Date.now()): boolean {
  if (offer.availabilityStatus && inactiveStatus.test(offer.availabilityStatus)) return false;
  // CheapShark returns this 0/1 flag; a non-sale listing isn't an active deal.
  if (offer.isOnSale === false) return false;
  const expiresAt = parseOfferExpiration(offer.endDate);
  return expiresAt === undefined || expiresAt > now;
}
