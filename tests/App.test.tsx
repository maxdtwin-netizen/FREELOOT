import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import App from '../src/App';
import { fetchProvider, ProviderRequestError, type Offer } from '../src/api';

vi.mock('../src/api', async () => {
  const actual = await vi.importActual<typeof import('../src/api')>('../src/api');
  return { ...actual, fetchProvider: vi.fn() };
});

const makeOffer = (id: string, title: string, category: string, platforms: string[], source = 'GamerPower'): Offer => ({
  id, title, description: `${title} description`, url: `https://offers.test/${id}`, source, category, platforms,
  checkedAt: 1, image: 'https://images.test/game.jpg',
});
const game = makeOffer('a', 'Alpha Quest', 'Game', ['PC', 'Steam']);
const loot = makeOffer('b', 'Beta Loot', 'Loot', ['PC']);
const deal: Offer = { ...makeOffer('deal-1', 'Gamma Deal', 'Deal', ['PC'], 'CheapShark'), url: 'https://www.cheapshark.com/redirect?dealID=deal-1', price: '$2.99', priceOriginal: '$14.24', discount: '79% off', discountPercent: 79, salePriceValue: 2.99, normalPriceValue: 14.24, isOnSale: true };
const ok = (offers: Offer[]) => Promise.resolve({ offers, checkedAt: 1000 });
const discovery = () => screen.getByRole('heading', { name: /Find your next/ }).closest('section')!;

afterEach(() => { cleanup(); vi.resetAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); window.localStorage.clear(); });

describe('FREELOOT offer discovery UI', () => {
  it('filters by category and platform, sorts titles and clears filters', async () => {
    vi.mocked(fetchProvider).mockImplementation(async name => ({ offers: name === 'GamerPower' ? [game, loot] : [], checkedAt: 1000 }));
    render(<App />);
    await screen.findAllByText('Alpha Quest');
    const section = discovery();
    fireEvent.change(within(section).getByLabelText('Category'), { target: { value: 'DLC / In-game content' } });
    expect(within(section).getByText('Beta Loot')).toBeInTheDocument();
    expect(within(section).queryByText('Alpha Quest')).not.toBeInTheDocument();
    fireEvent.change(within(section).getByLabelText('Category'), { target: { value: 'All offers' } });
    fireEvent.change(within(section).getByLabelText('Platform'), { target: { value: 'Steam' } });
    expect(within(section).getByText('Alpha Quest')).toBeInTheDocument();
    expect(within(section).queryByText('Beta Loot')).not.toBeInTheDocument();
    fireEvent.change(within(section).getByLabelText('Platform'), { target: { value: 'All platforms' } });
    fireEvent.change(within(section).getByLabelText('Sort offers'), { target: { value: 'Title A–Z' } });
    const titles = within(section).getAllByRole('heading').map(element => element.textContent);
    expect(titles.indexOf('Alpha Quest')).toBeLessThan(titles.indexOf('Beta Loot'));
    fireEvent.click(within(section).getByText('Clear filters'));
    expect(within(section).getByLabelText('Category')).toHaveValue('All offers');
    expect(within(section).getByLabelText('Platform')).toHaveValue('All platforms');
  });

  it('searches and clears search; shows an empty-results state', async () => {
    vi.mocked(fetchProvider).mockImplementation(async name => ({ offers: name === 'GamerPower' ? [game, loot] : [], checkedAt: 1000 }));
    render(<App />);
    await screen.findAllByText('Alpha Quest');
    const section = discovery();
    const input = screen.getByLabelText('Search offers');
    fireEvent.change(input, { target: { value: 'Beta' } });
    expect(within(section).getByText('Beta Loot')).toBeInTheDocument();
    expect(within(section).queryByText('Alpha Quest')).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'nothing matches' } });
    expect(within(section).getByText('No matching offers')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Giveaways' })).getByText('Alpha Quest')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Featured spotlight' })).getByRole('link', { name: /View offer/ })).toHaveAttribute('href', 'https://offers.test/a');
    fireEvent.change(input, { target: { value: '' } });
    expect(within(section).getByText('Alpha Quest')).toBeInTheDocument();
    expect(within(section).getByText('Beta Loot')).toBeInTheDocument();
  });

  it('fetches both live sources and displays CheapShark price and discount data', async () => {
    vi.mocked(fetchProvider).mockImplementation(async name => ok(name === 'GamerPower' ? [game] : name === 'CheapShark' ? [deal] : []));
    render(<App />);
    const section = discovery();
    expect(await within(section).findByText('Gamma Deal')).toBeInTheDocument();
    expect(within(section).getByText('$2.99')).toBeInTheDocument();
    expect(within(section).getByText('79% off')).toBeInTheDocument();
    expect(fetchProvider).toHaveBeenCalledTimes(3);
    expect(fetchProvider).toHaveBeenCalledWith('GamerPower', expect.any(AbortSignal));
    expect(fetchProvider).toHaveBeenCalledWith('CheapShark', expect.any(AbortSignal));
    expect(fetchProvider).toHaveBeenCalledWith('Epic Games Store', expect.any(AbortSignal));
  });

  it('shows Epic My Time at Sandrock as a regional Free Promotion with its official link and claim window', async () => {
    const sandrock: Offer = { ...game, id: 'epic-sandrock', title: 'My Time at Sandrock', source: 'Epic Games Store', category: 'Free Promotion', url: 'https://store.epicgames.com/p/my-time-at-sandrock', price: 'Free', startDate: '2026-12-17T16:00:00Z', endDate: '2026-12-18T16:00:00Z' };
    vi.mocked(fetchProvider).mockImplementation(async name => name === 'Epic Games Store' ? { offers: [sandrock], checkedAt: Date.now(), region: 'PL' } : ok(name === 'GamerPower' ? [game] : []));
    render(<App />);
    const promotions = screen.getByRole('region', { name: 'Free Promotions' });
    expect(await within(promotions).findByText('My Time at Sandrock')).toBeInTheDocument();
    expect(within(promotions).getAllByText('FREE PROMOTION').length).toBeGreaterThanOrEqual(1);
    expect(within(promotions).getByText(/Ends 2026-12-18T16:00:00Z/)).toBeInTheDocument();
    expect(within(promotions).getAllByRole('link', { name: /View offer/ }).some(link => link.getAttribute('href') === 'https://store.epicgames.com/p/my-time-at-sandrock')).toBe(true);
    expect(screen.getByText(/Region PL/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Free Epic Games' }));
    expect(within(discovery()).getByText('My Time at Sandrock')).toBeInTheDocument();
  });

  it('removes an Epic promotion as soon as its stated end time passes', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T17:00:00Z'));
    const expiring: Offer = { ...game, id: 'epic-expiring', title: 'My Time at Sandrock', source: 'Epic Games Store', category: 'Free Promotion', url: 'https://store.epicgames.com/p/my-time-at-sandrock', endDate: '2026-12-17T17:00:02Z' };
    vi.mocked(fetchProvider).mockImplementation(async name => ({ offers: name === 'Epic Games Store' ? [expiring] : [], checkedAt: Date.now() }));
    render(<App />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(screen.getAllByText('My Time at Sandrock').length).toBeGreaterThan(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(screen.queryAllByText('My Time at Sandrock')).toHaveLength(0);
  });

  it('keeps GamerPower and CheapShark offers visible when Epic fails', async () => {
    vi.mocked(fetchProvider).mockImplementation(async name => {
      if (name === 'Epic Games Store') throw new Error('Epic unavailable');
      return ok(name === 'GamerPower' ? [game] : [deal]);
    });
    render(<App />);
    expect(await within(discovery()).findByText('Alpha Quest')).toBeInTheDocument();
    expect(within(discovery()).getByText('Gamma Deal')).toBeInTheDocument();
    expect(await screen.findByText('Epic unavailable')).toBeInTheDocument();
    expect(screen.getByText(/Epic Games Store is unavailable/)).toBeInTheDocument();
    expect(screen.getAllByText('1 current offers loaded')).toHaveLength(2);
  });

  it('opens the separate Steam release view without changing provider requests', async () => {
    vi.mocked(fetchProvider).mockImplementation(async () => ({ offers: [], checkedAt: 1000 }));
    const steamFetch = vi.fn().mockResolvedValue({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ releases: [], checkedAt: 1000 }) });
    vi.stubGlobal('fetch', steamFetch);
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'New Steam Free Games' }));
    expect(await screen.findByRole('heading', { name: 'New Free Releases' })).toBeInTheDocument();
    expect(await screen.findByText('No verified free releases in this period')).toBeInTheDocument();
    expect(steamFetch).toHaveBeenCalledWith('/.netlify/functions/steam-free-releases', expect.objectContaining({ headers: { Accept: 'application/json' } }));
    expect(fetchProvider).toHaveBeenCalledTimes(3);
  });

  it('filters expired offers from both providers before counts and featured selection', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const expiredGame = { ...game, id: 'expired-game', title: 'Expired Game', endDate: '2025-12-31T23:59:59Z' };
    const currentGame = { ...game, id: 'current-game', title: 'Current Game', endDate: '2026-01-02T00:00:00Z' };
    const inactiveDeal = { ...deal, id: 'inactive-deal', title: 'Inactive Deal', isOnSale: false };
    const currentDeal = { ...deal, id: 'current-deal', title: 'Current Deal', isOnSale: true };
    vi.mocked(fetchProvider).mockImplementation(async name => ({ offers: name === 'GamerPower' ? [expiredGame, currentGame] : name === 'CheapShark' ? [inactiveDeal, currentDeal] : [], checkedAt: Date.now() }));
    render(<App />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const section = discovery();
    expect(within(section).getByText('Current Game')).toBeInTheDocument();
    expect(within(section).getByText('Current Deal')).toBeInTheDocument();
    expect(within(section).queryByText('Expired Game')).not.toBeInTheDocument();
    expect(within(section).queryByText('Inactive Deal')).not.toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Featured spotlight' })).getByRole('heading', { name: 'Current Game' })).toBeInTheDocument();
    expect(screen.getAllByText('1 current offers loaded')).toHaveLength(2);
  });

  it('keeps expired entries out of every discovery section and shows honest empty sections', async () => {
    const expired = { ...game, id: 'expired', title: 'Expired Only', endDate: '2000-01-01T00:00:00Z' };
    vi.mocked(fetchProvider).mockImplementation(async name => ({ offers: name === 'GamerPower' ? [expired] : [], checkedAt: 1000 }));
    render(<App />);
    await screen.findByText(/No permanent free-to-play games or current free-claim promotions/);
    expect(screen.queryByText('Expired Only')).not.toBeInTheDocument();
    expect(screen.getByText('No current giveaways found in the valid provider offers.')).toBeInTheDocument();
    expect(screen.getByText('No current best deals found in the valid provider offers.')).toBeInTheDocument();
  });

  it('deduplicates a free claim and paid deal while preserving both safe provider links', async () => {
    const freeClaim = { ...game, id: 'gp-portal', title: 'Portal 2 - Steam Key Giveaway', url: 'https://gamerpower.test/portal' };
    const paidDeal = { ...deal, id: 'cs-portal', title: 'PORTAL 2!', url: 'https://www.cheapshark.com/redirect?dealID=portal' };
    vi.mocked(fetchProvider).mockImplementation(async name => ({ offers: name === 'GamerPower' ? [freeClaim] : name === 'CheapShark' ? [paidDeal] : [], checkedAt: 1000 }));
    render(<App />);
    const section = discovery();
    await within(section).findByText('Portal 2 - Steam Key Giveaway');
    expect(within(section).getAllByRole('article')).toHaveLength(1);
    expect(within(section).getByRole('link', { name: /View Portal 2 - Steam Key Giveaway at FREELOOT/ })).toHaveAttribute('href', freeClaim.url);
    const alternate = within(section).getByRole('link', { name: /CheapShark/ });
    expect(alternate).toHaveAttribute('href', paidDeal.url);
    expect(alternate).toHaveAttribute('target', '_blank');
    expect(alternate).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('opens a game detail and comparison panel with available provider data and honest missing fields', async () => {
    const freeClaim = { ...game, id: 'gp-portal', title: 'Portal 2 - Steam Key Giveaway', url: 'https://gamerpower.test/portal' };
    const paidDeal = { ...deal, id: 'cs-portal', title: 'PORTAL 2!', url: 'https://www.cheapshark.com/redirect?dealID=portal' };
    vi.mocked(fetchProvider).mockImplementation(async name => ({ offers: name === 'GamerPower' ? [freeClaim] : name === 'CheapShark' ? [paidDeal] : [], checkedAt: 1000 }));
    render(<App />);
    const section = discovery();
    await within(section).findByText('Portal 2 - Steam Key Giveaway');
    fireEvent.click(within(section).getByRole('button', { name: 'Details & compare' }));
    const dialog = await screen.findByRole('dialog', { name: 'Portal 2 - Steam Key Giveaway' });
    expect(within(dialog).getByRole('heading', { name: /Current valid offers/ })).toBeInTheDocument();
    expect(within(dialog).getByText('GamerPower')).toBeInTheDocument();
    expect(within(dialog).getByText('CheapShark')).toBeInTheDocument();
    expect(within(dialog).getByText('$2.99')).toBeInTheDocument();
    expect(within(dialog).getByText('Developer / publisher')).toBeInTheDocument();
    expect(within(dialog).getAllByText('Not supplied by active providers')).toHaveLength(4);
    const providerLink = within(dialog).getAllByRole('link', { name: 'View source ↗' })[0];
    expect(providerLink).toHaveAttribute('href', freeClaim.url);
    expect(providerLink).toHaveAttribute('rel', 'noopener noreferrer');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close game details' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('updates comparison offers when one grouped provider offer expires while details stay open', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const expiringFree = { ...game, id: 'gp-expiring', title: 'Portal 2 - Steam Key Giveaway', endDate: '2026-01-01T00:00:01.000Z' };
    const activeDeal = { ...deal, id: 'cs-active', title: 'Portal 2' };
    vi.mocked(fetchProvider).mockImplementation(async name => ({ offers: name === 'GamerPower' ? [expiringFree] : name === 'CheapShark' ? [activeDeal] : [], checkedAt: Date.now() }));
    render(<App />);
    const section = discovery();
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    fireEvent.click(within(section).getByRole('button', { name: 'Details & compare' }));
    let dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('GamerPower')).toBeInTheDocument();
    expect(within(dialog).getByText('CheapShark')).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByText('GamerPower')).not.toBeInTheDocument();
    expect(within(dialog).getByText('CheapShark')).toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: /Current valid offers 1/ })).toBeInTheDocument();
  });

  it('removes an offer exactly at its expiration while the page remains mounted', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const expiring = { ...game, id: 'expiring', title: 'Expiring Game', endDate: '2026-01-01T00:00:01.000Z' };
    vi.mocked(fetchProvider).mockImplementation(async name => ({ offers: name === 'GamerPower' ? [expiring] : [], checkedAt: Date.now() }));
    render(<App />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(within(discovery()).getByText('Expiring Game')).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(within(discovery()).queryByText('Expiring Game')).not.toBeInTheDocument();
  });

  it('enforces a provider-specific Retry-After countdown and unlocks that provider retry', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    let gamerPowerAttempt = 0;
    vi.mocked(fetchProvider).mockImplementation(async name => {
      if (name === 'Epic Games Store') return { offers: [], checkedAt: Date.now() };
      if (name === 'CheapShark') return { offers: [], checkedAt: Date.now() };
      if (gamerPowerAttempt++ === 0) throw new ProviderRequestError('Rate limited', 429, 2000);
      return { offers: [game], checkedAt: Date.now() };
    });
    render(<App />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(screen.getByText(/Retry available in 2s/)).toBeInTheDocument();
    const retry = screen.getByRole('button', { name: 'Retry in 2s' });
    expect(retry).toBeDisabled();
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    expect(screen.getByRole('button', { name: 'Retry GamerPower' })).toBeEnabled();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry GamerPower' })); await Promise.resolve(); await Promise.resolve(); });
    expect(within(discovery()).getByText('Alpha Quest')).toBeInTheDocument();
    expect(fetchProvider).toHaveBeenCalledTimes(4);
  });

  it('isolates GamerPower failure from CheapShark and recovers GamerPower on retry', async () => {
    let gamerPowerAttempt = 0;
    vi.mocked(fetchProvider).mockImplementation(async name => {
      if (name === 'Epic Games Store') return ok([]);
      if (name === 'CheapShark') return ok([deal]);
      if (gamerPowerAttempt++ === 0) throw new Error('GamerPower temporary error');
      return ok([game]);
    });
    render(<App />);
    expect(await screen.findByText('GamerPower temporary error')).toBeInTheDocument();
    expect(await within(discovery()).findByText('Gamma Deal')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry GamerPower' }));
    expect(await within(discovery()).findByText('Alpha Quest')).toBeInTheDocument();
    expect(within(discovery()).getByText('Gamma Deal')).toBeInTheDocument();
  });

  it('isolates CheapShark failure while GamerPower offers remain visible and retryable', async () => {
    let cheapSharkAttempt = 0;
    vi.mocked(fetchProvider).mockImplementation(async name => {
      if (name === 'Epic Games Store') return ok([]);
      if (name === 'GamerPower') return ok([game]);
      if (cheapSharkAttempt++ === 0) throw new Error('CheapShark temporary error');
      return ok([deal]);
    });
    render(<App />);
    expect(await within(discovery()).findByText('Alpha Quest')).toBeInTheDocument();
    expect(await screen.findByText('CheapShark temporary error')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry CheapShark' }));
    expect(await within(discovery()).findByText('Gamma Deal')).toBeInTheDocument();
    expect(within(discovery()).getByText('Alpha Quest')).toBeInTheDocument();
  });

  it('renders safe external link attributes and offer URLs', async () => {
    vi.mocked(fetchProvider).mockImplementation(async name => ok(name === 'GamerPower' ? [game] : name === 'CheapShark' ? [deal] : []));
    render(<App />);
    const section = discovery();
    await within(section).findByText('Alpha Quest');
    await within(section).findByText('Gamma Deal');
    const gameLink = within(section).getByRole('link', { name: 'View Alpha Quest at FREELOOT' });
    expect(gameLink).toHaveAttribute('href', 'https://offers.test/a');
    expect(gameLink).toHaveAttribute('target', '_blank');
    expect(gameLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(section).getByRole('link', { name: 'View Gamma Deal at FREELOOT' })).toHaveAttribute('href', 'https://www.cheapshark.com/redirect?dealID=deal-1');
    expect(within(screen.getByRole('region', { name: 'Featured spotlight' })).getByRole('link', { name: /View offer/ })).toHaveAttribute('href', 'https://offers.test/a');
    fireEvent.change(within(section).getByLabelText('Category'), { target: { value: 'Discount' } });
    expect(within(section).getByText('Gamma Deal')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Featured spotlight' })).getByRole('link', { name: /View offer/ })).toHaveAttribute('href', 'https://offers.test/a');
  });

  it('keeps other discovery sections visible when Free Games has no confirmed permanent offers', async () => {
    vi.mocked(fetchProvider).mockImplementation(async name => ok(name === 'GamerPower' ? [game] : name === 'CheapShark' ? [deal] : []));
    render(<App />);
    await within(discovery()).findByText('Alpha Quest');
    fireEvent.change(screen.getByLabelText('Search offers'), { target: { value: 'stale search' } });
    fireEvent.change(within(discovery()).getByLabelText('Platform'), { target: { value: 'PlayStation' } });
    fireEvent.click(screen.getByRole('button', { name: 'Free Epic Games' }));
    expect(screen.getByLabelText('Search offers')).toHaveValue('');
    expect(within(discovery()).getByLabelText('Platform')).toHaveValue('All platforms');
    const freeSection = screen.getByRole('region', { name: 'Free Games' });
    expect(within(freeSection).getByText(/No permanent free-to-play games or current free-claim promotions/)).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Giveaways' })).getByText('Alpha Quest')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Best Deals' })).getByText('Gamma Deal')).toBeInTheDocument();
    expect(within(discovery()).getByText('No matching offers')).toBeInTheDocument();
  });

  it('saves once, reflects state across duplicate cards and persists across app reloads', async () => {
    vi.mocked(fetchProvider).mockImplementation(async name => ok(name === 'GamerPower' ? [game] : []));
    const first = render(<App />);
    await screen.findAllByText('Alpha Quest');
    const buttons = screen.getAllByRole('button', { name: '＋ Wishlist' });
    fireEvent.click(buttons[0]);
    expect(screen.getAllByRole('button', { name: '♥ Wishlisted' }).length).toBeGreaterThan(0);
    expect(window.localStorage.getItem('freeloot.personalization.v1')).toContain('Alpha Quest');
    first.unmount();
    render(<App />);
    await screen.findAllByText('Alpha Quest');
    expect(screen.getAllByRole('button', { name: '♥ Wishlisted' }).length).toBeGreaterThan(0);
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('button', { name: /Wishlist/ }));
    expect(await screen.findByRole('heading', { name: 'Wishlist' })).toBeInTheDocument();
    expect(screen.getByText('Alpha Quest')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: '♥ Wishlisted' })[0]);
    expect(await screen.findByText('Your wishlist is empty')).toBeInTheDocument();
  });

  it('follows and unfollows a game and shows only a strict current group match', async () => {
    const edition = { ...game, id: 'edition', title: 'Alpha Quest Deluxe Edition' };
    vi.mocked(fetchProvider).mockImplementation(async name => ok(name === 'GamerPower' ? [game, edition] : []));
    render(<App />);
    await screen.findAllByText('Alpha Quest');
    fireEvent.click(screen.getAllByRole('button', { name: '☆ Follow' })[0]);
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('button', { name: /Followed/ }));
    expect(await screen.findByRole('heading', { name: 'Followed Games' })).toBeInTheDocument();
    expect(screen.getByText('Alpha Quest')).toBeInTheDocument();
    expect(screen.queryByText('Alpha Quest Deluxe Edition')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: '★ Following' }).length).toBeGreaterThan(0);
  });

  it('allows wishlist and follow actions inside the game detail panel', async () => {
    vi.mocked(fetchProvider).mockImplementation(async name => ok(name === 'GamerPower' ? [game] : []));
    render(<App />);
    const section = discovery();
    await within(section).findByText('Alpha Quest');
    fireEvent.click(within(section).getAllByRole('button', { name: 'Details & compare' })[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '＋ Wishlist' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '☆ Follow' }));
    expect(within(dialog).getByRole('button', { name: '♥ Wishlisted' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(dialog).getByRole('button', { name: '★ Following' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('records a second live CheapShark observation and displays the actual prior price', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    let response = 0;
    const observed = (price: number, checkedAt: number): Offer => ({ ...deal, id: 'cs-price', title: 'Gamma Deal', storeId: '1', storeName: 'Steam', currency: 'USD', salePriceValue: price, checkedAt });
    vi.mocked(fetchProvider).mockImplementation(async name => ({ offers: name === 'CheapShark' ? [observed(response++ === 0 ? 20 : 15, response === 1 ? 1000 : 2000)] : [], checkedAt: Date.now() }));
    const first = render(<App />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(window.localStorage.getItem('freeloot.personalization.v1')).toContain('"price":20');
    first.unmount();
    vi.setSystemTime(2000);
    render(<App />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(screen.getAllByText(/From USD 20\.00/).length).toBeGreaterThan(0);
    expect(window.localStorage.getItem('freeloot.personalization.v1')).toContain('"price":15');
  });

  it('does not request notification permission until explicitly enabled and can disable it', async () => {
    const requestPermission = vi.fn().mockResolvedValue('granted');
    class MockNotification {
      static permission: NotificationPermission = 'default';
      static requestPermission = requestPermission;
      constructor(_title: string, _options?: NotificationOptions) {}
    }
    vi.stubGlobal('Notification', MockNotification);
    vi.mocked(fetchProvider).mockImplementation(async () => ok([]));
    render(<App />);
    expect(requestPermission).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'Enable notifications' }));
    expect(await screen.findByText(/Notifications enabled/)).toBeInTheDocument();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem('freeloot.personalization.v1')).toContain('"notificationsEnabled":true');
    fireEvent.click(screen.getByRole('button', { name: 'Disable notifications' }));
    expect(screen.getByText('Notifications are disabled.')).toBeInTheDocument();
    expect(window.localStorage.getItem('freeloot.personalization.v1')).toContain('"notificationsEnabled":false');
    vi.unstubAllGlobals();
  });

  it('shows saved games without an active offer after expiration and clears local data with confirmation', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const expiring = { ...game, endDate: '2026-01-01T00:00:01.000Z' };
    vi.mocked(fetchProvider).mockImplementation(async name => ok(name === 'GamerPower' ? [expiring] : []));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<App />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    fireEvent.click(screen.getAllByRole('button', { name: '＋ Wishlist' })[0]);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('button', { name: /Wishlist/ }));
    expect(screen.getByText('No currently valid offer from the active providers.')).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: /Alpha Quest/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear local FREELOOT data' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem('freeloot.personalization.v1')).toBeNull();
  });
});






