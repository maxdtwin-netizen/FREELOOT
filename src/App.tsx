import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchProvider, type Offer, type ProviderName, ProviderRequestError } from './api';
import { isOfferAvailable, parseOfferExpiration } from './offerValidity';
import { classifyOffer, filterOfferGroups, groupDuplicateOffers, groupsForSection, sortOfferGroups, type DiscoverySection, type OfferGroup } from './offerDiscovery';
import {
  captureNewFreeOffers, clearPersonalData, emptyPersonalData, loadPersonalData, matchesSavedGame,
  previousRecordedPrice, recordObservedPrices, recordSentNotifications, savePersonalData, snapshotGame,
  toggleSavedGame, unseenNotifications, type LocalNotification, type LocalPersonalData, type SavedGame,
} from './personalization';
import './style.css';
import SteamReleasesPage from './SteamReleasesPage';

type ProviderState = {
  loading: boolean;
  error: string | null;
  offers: Offer[];
  checkedAt: number | null;
  retryAt: number | null;
  region?: string;
  disabled?: boolean;
};

const initialState: ProviderState = { loading: true, error: null, offers: [], checkedAt: null, retryAt: null };

function useProvider(name: ProviderName, refreshMs?: number) {
  const [state, setState] = useState<ProviderState>(initialState);
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    const controller = new AbortController();
    setState(current => ({ ...current, loading: true, error: null, disabled: false }));
    fetchProvider(name, controller.signal)
      .then(result => setState({ loading: false, error: null, offers: result.offers, checkedAt: result.checkedAt, retryAt: null, region: result.region }))
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === 'AbortError') return;
        const retryAfter = error instanceof ProviderRequestError ? error.retryAfterMs : undefined;
        setState(current => ({
          ...current,
          loading: false,
          error: error instanceof Error ? error.message : 'Unknown provider error',
          retryAt: retryAfter && retryAfter > 0 ? Date.now() + retryAfter : null,
        }));
      });
    return () => controller.abort();
  }, [name, attempt]);

  useEffect(() => {
    if (!refreshMs) return;
    const timer = window.setInterval(() => {
      const current = stateRef.current;
      if (!current.loading && (!current.retryAt || Date.now() >= current.retryAt)) setAttempt(value => value + 1);
    }, refreshMs);
    return () => window.clearInterval(timer);
  }, [refreshMs]);

  useEffect(() => {
    if (!state.retryAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [state.retryAt]);

  const remainingMs = state.retryAt ? Math.max(0, state.retryAt - now) : 0;
  return {
    ...state,
    remainingMs,
    retry: () => { if (!state.loading && remainingMs === 0) setAttempt(value => value + 1); },
  };
}

function timestamp(value: number | null) {
  return value ? new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Not checked yet';
}
function browserStorageAvailable() {
  try { return typeof window !== 'undefined' && !!window.localStorage; } catch { return false; }
}

function offerLabel(offer: Offer) {
  switch (classifyOffer(offer)) {
    case 'Free Game': return 'FREE GAME';
    case 'Free Promotion': return 'FREE PROMOTION';
    case 'Giveaway': return offer.source === 'CheapShark' && offer.salePriceValue === 0 ? 'FREE PROMO' : 'GIVEAWAY';
    case 'Discount': return 'DISCOUNT';
    case 'DLC / In-game content': return 'DLC / IN-GAME';
    case 'Free weekend / access promotion': return 'ACCESS PROMO';
    default: return 'OFFER';
  }
}
function offerLabelClass(offer: Offer) {
  const type = classifyOffer(offer);
  return type === 'Discount' ? 'discount' : type === 'DLC / In-game content' ? 'content' : type === 'Free weekend / access promotion' ? 'access' : type === 'Free Game' ? 'free-game' : type === 'Free Promotion' ? 'free-promotion' : type === 'Giveaway' ? 'giveaway' : 'other';
}

function GameActions({ saved, followed, onWishlist, onFollow }: { saved: boolean; followed: boolean; onWishlist: () => void; onFollow: () => void }) {
  return <div className="game-actions">
    <button className={saved ? 'selected' : ''} aria-pressed={saved} onClick={onWishlist}>{saved ? '♥ Wishlisted' : '＋ Wishlist'}</button>
    <button className={followed ? 'selected' : ''} aria-pressed={followed} onClick={onFollow}>{followed ? '★ Following' : '☆ Follow'}</button>
  </div>;
}

function OfferCard({ offer, relatedOffers = [], onDetails, groupKey, priceHistory = [], saved, followed, onWishlist, onFollow }: {
  offer: Offer; relatedOffers?: Offer[]; onDetails: () => void; groupKey: string; priceHistory?: LocalPersonalData['priceObservations'];
  saved: boolean; followed: boolean; onWishlist: () => void; onFollow: () => void;
}) {
  const [brokenImage, setBrokenImage] = useState(false);
  const parsedEndDate = parseOfferExpiration(offer.endDate);
  const previousPrice = previousRecordedPrice(priceHistory, groupKey, offer);

  return (
    <article className="offer-card">
      <a className="offer-art" href={offer.url} target="_blank" rel="noopener noreferrer" aria-label={`View ${offer.title} at FREELOOT`}>
        {offer.image && !brokenImage
          ? <img src={offer.image} alt={`${offer.title} artwork`} loading="lazy" onError={() => setBrokenImage(true)} />
          : <div className="art-fallback"><span>F</span><small>ARTWORK UNAVAILABLE</small></div>}
        <span className={`offer-ribbon ${offerLabelClass(offer)}`}>{offerLabel(offer)}</span>
      </a>
      <div className="offer-info">
        <div className="offer-meta"><span className={`offer-kind ${offerLabelClass(offer)}`}>{offerLabel(offer)}</span><span>{offer.source}</span></div>
        <h3 title={offer.title}><button className="offer-title-button" onClick={onDetails}>{offer.title}</button></h3>
        <p className="offer-description">{offer.description || 'View the source for offer details.'}</p>
        <div className="offer-details">
          <span>{offer.platforms.join(' · ') || 'Platform details at source'}</span>
          {offer.startDate && !Number.isNaN(Date.parse(offer.startDate)) && <time>Starts {new Date(offer.startDate).toLocaleString()}</time>}
          {offer.endDate && parsedEndDate !== undefined && <time>Ends {offer.endDate}</time>}
        </div>
        {(offer.price || offer.discount) && <div className="offer-price">{offer.price && <strong>{offer.price}</strong>}{offer.priceOriginal && offer.discount && <del>{offer.priceOriginal}</del>}{offer.discount && <span>{offer.discount}</span>}</div>}
        {previousPrice && <div className="price-drop-hint">↓ From {previousPrice.currency} {previousPrice.price.toFixed(2)} (observed {new Date(previousPrice.observedAt).toLocaleDateString()})</div>}
        {relatedOffers.length > 0 && <div className="related-offers"><span>Also listed by</span>{relatedOffers.map((related, index) => <a key={`${related.id}-${index}`} href={related.url} target="_blank" rel="noopener noreferrer" title={`View ${offer.title} at ${related.source}`}>{related.source} ↗</a>)}</div>}
        <GameActions saved={saved} followed={followed} onWishlist={onWishlist} onFollow={onFollow} />
        <button className="details-button" onClick={onDetails}>Details & compare</button>
        <a className="claim-button" href={offer.url} target="_blank" rel="noopener noreferrer">View offer <span>↗</span></a>
      </div>
    </article>
  );
}

function OfferGroupCard({ group, onDetails, priceHistory, saved, followed, onWishlist, onFollow }: {
  group: OfferGroup; onDetails: () => void; priceHistory: LocalPersonalData['priceObservations']; saved: boolean; followed: boolean;
  onWishlist: () => void; onFollow: () => void;
}) {
  return <OfferCard offer={group.primary} relatedOffers={group.offers.filter(offer => offer.id !== group.primary.id)} onDetails={onDetails} groupKey={group.key} priceHistory={priceHistory} saved={saved} followed={followed} onWishlist={onWishlist} onFollow={onFollow} />;
}

function DiscoveryShelves({ groups, loading, onDetails, priceHistory, isSaved, isFollowed, onWishlist, onFollow }: {
  groups: OfferGroup[]; loading: boolean; onDetails: (key: string) => void; priceHistory: LocalPersonalData['priceObservations'];
  isSaved: (key: string) => boolean; isFollowed: (key: string) => boolean; onWishlist: (group: OfferGroup) => void; onFollow: (group: OfferGroup) => void;
}) {
  const sections: { name: DiscoverySection | 'Featured Offers'; title: string; detail: string }[] = [
    { name: 'Featured Offers', title: 'Featured Offers', detail: 'Strong current offers, with free claims prioritized over discounts.' },
    { name: 'Free Game', title: 'Free Games', detail: 'Permanent free-to-play games and current free-to-claim promotions, labeled separately.' },
    { name: 'Giveaway', title: 'Giveaways', detail: 'Limited-time game claims; the source does not establish permanent ownership.' },
    { name: 'Free Promotions', title: 'Free Promotions', detail: 'Free DLC, in-game content, giveaways and temporary access.' },
    { name: 'Best Deals', title: 'Best Deals', detail: 'Current discounts ranked by provider price data.' },
  ];
  return <div className="discovery-shelves">{sections.map(section => {
    const sectionGroups = section.name === 'Featured Offers' ? groups : sortOfferGroups(groupsForSection(groups, section.name), section.name === 'Best Deals' ? 'Largest discount' : 'Recommended');
    const offers = sectionGroups.slice(0, 3);
    return <section className="discovery-shelf" key={section.name} aria-label={section.title}>
      <div className="shelf-heading"><div><span className="section-kicker">LIVE DISCOVERY</span><h2>{section.title}</h2><p>{section.detail}</p></div><span>{sectionGroups.length} {sectionGroups.length === 1 ? 'OFFER' : 'OFFERS'}</span></div>
      {offers.length > 0 ? <div className="offer-grid">{offers.map(group => <OfferGroupCard key={group.key} group={group} onDetails={() => onDetails(group.key)} priceHistory={priceHistory} saved={isSaved(group.key)} followed={isFollowed(group.key)} onWishlist={() => onWishlist(group)} onFollow={() => onFollow(group)} />)}</div>
        : <p className="shelf-empty" role="status">{loading ? 'Checking live sources…' : section.name === 'Free Game'
          ? 'No permanent free-to-play games or current free-claim promotions are available.'
          : `No current ${section.title.toLowerCase()} found in the valid provider offers.`}</p>}
    </section>;
  })}</div>;
}

function GameDetailPanel({ group, onClose, now, saved, followed, onWishlist, onFollow, priceHistory }: {
  group: OfferGroup; onClose: () => void; now: number; saved: boolean; followed: boolean; onWishlist: () => void; onFollow: () => void;
  priceHistory: LocalPersonalData['priceObservations'];
}) {
  const validOffers = group.offers.filter(offer => isOfferAvailable(offer, now));
  if (!validOffers.length) return null;
  const primary = group.primary && validOffers.some(offer => offer.id === group.primary.id) ? group.primary : validOffers[0];
  const description = validOffers.find(offer => offer.source === 'GamerPower' && offer.description.trim() && !/^current gamerpower (?:giveaway|offer)\.?$/i.test(offer.description.trim()))?.description;
  const artwork = validOffers.find(offer => offer.image)?.image;
  const platforms = [...new Set(validOffers.flatMap(offer => offer.platforms))];
  const releaseDate = validOffers.find(offer => offer.releaseDateMs)?.releaseDateMs;

  return <div className="detail-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="game-detail" role="dialog" aria-modal="true" aria-labelledby="game-detail-title">
      <button className="detail-close" aria-label="Close game details" onClick={onClose}>×</button>
      <div className="detail-art">{artwork ? <img src={artwork} alt={`${primary.title} artwork`} /> : <div className="art-fallback"><span>F</span><small>ARTWORK UNAVAILABLE</small></div>}</div>
      <div className="detail-content">
        <span className={`offer-kind ${offerLabelClass(primary)}`}>{offerLabel(primary)}</span>
        <h2 id="game-detail-title">{primary.title}</h2>
        <GameActions saved={saved} followed={followed} onWishlist={onWishlist} onFollow={onFollow} />
        <p className="detail-description">{description || 'A game description is not supplied by the active providers.'}</p>
        <dl className="detail-facts">
          <div><dt>Platforms</dt><dd>{platforms.length ? platforms.join(', ') : 'Not supplied'}</dd></div>
          <div><dt>Offer type</dt><dd>{primary.category || 'Not supplied'}</dd></div>
          <div><dt>Genre</dt><dd>Not supplied by active providers</dd></div>
          <div><dt>Developer / publisher</dt><dd>Not supplied by active providers</dd></div>
          <div><dt>Release date</dt><dd>{releaseDate ? new Date(releaseDate).toLocaleDateString() : 'Not supplied by active providers'}</dd></div>
          <div><dt>Official website</dt><dd>Not supplied by active providers</dd></div>
        </dl>
        <h3>Current valid offers <span>{validOffers.length}</span></h3>
        <div className="detail-offers">{validOffers.map((offer, index) => <article className="detail-offer" key={`${offer.id}-${index}`}>
          <div><strong>{offer.source}</strong><span>{offerLabel(offer)}</span></div>
          <div className="detail-price">{offer.price ? <b>{offer.price}</b> : <span>Price not supplied</span>}{offer.priceOriginal && offer.discount && <del>{offer.priceOriginal}</del>}{offer.discount && <em>{offer.discount}</em>}{previousRecordedPrice(priceHistory, group.key, offer) && <small>Previously {previousRecordedPrice(priceHistory, group.key, offer)!.currency} {previousRecordedPrice(priceHistory, group.key, offer)!.price.toFixed(2)} on {new Date(previousRecordedPrice(priceHistory, group.key, offer)!.observedAt).toLocaleDateString()}</small>}</div>
          <a href={offer.url} target="_blank" rel="noopener noreferrer">View source ↗</a>
        </article>)}</div>
        <p className="metadata-credit">Game information and artwork above come from the named offer provider. No popularity data is available here.</p>
      </div>
    </section>
  </div>;
}

type PersonalView = 'wishlist' | 'followed';
function SavedArtwork({ image, title }: { image?: string; title: string }) {
  const [broken, setBroken] = useState(false);
  return image && !broken
    ? <img src={image} alt={`${title} artwork`} onError={() => setBroken(true)} />
    : <div className="art-fallback"><span>F</span><small>ARTWORK UNAVAILABLE</small></div>;
}

function PersonalGamesPage({ view, entries, groups, waiting, unavailable, priceHistory, isSaved, isFollowed, onDetails, onWishlist, onFollow, onRemove }: {
  view: PersonalView; entries: SavedGame[]; groups: OfferGroup[]; waiting: boolean; unavailable: boolean;
  priceHistory: LocalPersonalData['priceObservations']; isSaved: (key: string) => boolean; isFollowed: (key: string) => boolean;
  onDetails: (key: string) => void; onWishlist: (group: OfferGroup) => void; onFollow: (group: OfferGroup) => void; onRemove: (entry: SavedGame) => void;
}) {
  const wishlist = view === 'wishlist';
  const title = wishlist ? 'Wishlist' : 'Followed Games';
  return <section className="personal-page" aria-label={title}>
    <header className="personal-heading"><div><span className="section-kicker">YOUR LOCAL LIBRARY</span><h2>{title}</h2><p>{wishlist ? 'Saved games stay here even when an offer ends.' : 'Follow games to keep an eye on new free offers and observed price drops.'}</p></div><span>{entries.length} SAVED</span></header>
    {entries.length === 0
      ? <div className="personal-empty"><span className="empty-emblem">{wishlist ? '♥' : '☆'}</span><h3>{wishlist ? 'Your wishlist is empty' : 'You are not following any games'}</h3><p>Save or follow games from a live offer card or its detail panel.</p></div>
      : <div className="personal-game-grid">{entries.map(entry => {
        const group = matchesSavedGame(entry, groups);
        if (group) return <div className="personal-game" key={entry.gameKey}>
          <OfferGroupCard group={group} onDetails={() => onDetails(group.key)} priceHistory={priceHistory} saved={isSaved(group.key)} followed={isFollowed(group.key)} onWishlist={() => onWishlist(group)} onFollow={() => onFollow(group)} />
        </div>;
        return <article className="personal-no-offer" key={entry.gameKey}>
          <SavedArtwork image={entry.image} title={entry.title} />
          <div><span className="section-kicker">{entry.offerType.toUpperCase()}</span><h3>{entry.title}</h3><p>{waiting ? 'Checking current offers…' : unavailable ? 'A provider is unavailable, so current availability could not be fully checked.' : 'No currently valid offer from the active providers.'}</p></div>
          <button className="details-button" onClick={() => onRemove(entry)}>{wishlist ? 'Remove from Wishlist' : 'Unfollow game'}</button>
        </article>;
      })}</div>}
  </section>;
}

function SettingsPage({ enabled, message, storageAvailable, onEnable, onDisable, onClear }: {
  enabled: boolean; message: string; storageAvailable: boolean; onEnable: () => void; onDisable: () => void; onClear: () => void;
}) {
  return <section className="personal-page settings-page" aria-label="Settings">
    <header className="personal-heading"><div><span className="section-kicker">LOCAL PREFERENCES</span><h2>Settings</h2><p>FREELOOT stores personalization data in this browser only.</p></div></header>
    <article className="settings-card"><div><h3>Browser notifications</h3><p>Optional alerts for followed games becoming free or a price reduction that FREELOOT has observed. Notifications only work while FREELOOT is open.</p></div>
      {enabled ? <button className="details-button selected" onClick={onDisable}>Disable notifications</button> : <button className="claim-button" onClick={onEnable}>Enable notifications</button>}
      {message && <p className="settings-message" role="status">{message}</p>}
    </article>
    <article className="settings-card"><div><h3>Local data</h3><p>Wishlist, followed games, notification settings and observed CheapShark prices are saved in this browser. Clearing them does not affect provider services or browser notification permission.</p>
      {!storageAvailable && <p className="storage-warning" role="alert">Browser storage is unavailable or full. Changes still work for this session but may not persist.</p>}</div>
      <button className="clear-local-data" onClick={onClear}>Clear local FREELOOT data</button>
    </article>
  </section>;
}

function ProviderPanel({ name, data }: { name: ProviderName; data: ReturnType<typeof useProvider> }) {
  const wait = Math.ceil(data.remainingMs / 1000);
  return (
    <section className="provider-status">
      <div className="provider-heading">
        <div><span className="section-kicker">{data.disabled ? 'SOURCE STATUS' : 'LIVE SOURCE'}</span><h2>{name}</h2></div>
        <div className="provider-meta">
          <span>{data.disabled ? 'Temporarily disabled' : data.loading ? 'Checking…' : data.error ? 'Unavailable' : `Updated ${timestamp(data.checkedAt)}${data.region ? ` · Region ${data.region}` : ''}`}</span>
          <a href={name === 'GamerPower' ? 'https://www.gamerpower.net' : name === 'CheapShark' ? 'https://www.cheapshark.com' : 'https://store.epicgames.com/free-games'} target="_blank" rel="noopener noreferrer">Source ↗</a>
        </div>
      </div>
      {data.disabled
        ? <div className="provider-message" role="status">This provider is disabled in the current configuration.</div>
        : data.loading
          ? <div className="provider-message" role="status">Loading live offers…</div>
          : data.error
            ? <div className="provider-message error" role="alert"><span>{data.error}</span>{wait > 0 && <b aria-live="polite">Retry available in {wait}s</b>}<button onClick={data.retry} disabled={wait > 0}>{wait > 0 ? `Retry in ${wait}s` : `Retry ${name}`}</button></div>
            : data.offers.length === 0
              ? <div className="provider-message" role="status">No active offers found for this source.</div>
              : <span className="provider-summary">{data.offers.length} current offers loaded</span>}
    </section>
  );
}

const categories = ['All offers', 'Free Game', 'Giveaway', 'Discount', 'DLC / In-game content', 'Free weekend / access promotion'];
const platforms = ['All platforms', 'PC', 'Steam', 'PlayStation', 'Xbox', 'Nintendo Switch', 'Android'];

function App() {
  const [activeView, setActiveView] = useState<'discover' | PersonalView | 'settings' | 'steam-releases'>('discover');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All offers');
  const [platform, setPlatform] = useState('All platforms');
  const [sort, setSort] = useState('Recommended');
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const [personalData, setPersonalData] = useState<LocalPersonalData>(() => loadPersonalData());
  const [storageAvailable, setStorageAvailable] = useState(browserStorageAvailable);
  const [notificationMessage, setNotificationMessage] = useState('');
  const deliveredEvents = useRef(new Set<string>());
  const gamerPower = useProvider('GamerPower');
  const cheapShark = useProvider('CheapShark');
  const epicGames = useProvider('Epic Games Store', 15 * 60 * 1000);
  const [clockNow, setClockNow] = useState(Date.now());
  const providerOffers = useMemo(() => [...gamerPower.offers, ...cheapShark.offers, ...epicGames.offers], [gamerPower.offers, cheapShark.offers, epicGames.offers]);
  const nextExpiration = useMemo(() => providerOffers
    .map(offer => parseOfferExpiration(offer.endDate))
    .filter((timestamp): timestamp is number => timestamp !== undefined && timestamp > clockNow)
    .reduce<number | null>((nearest, timestamp) => nearest === null || timestamp < nearest ? timestamp : nearest, null), [providerOffers, clockNow]);

  useEffect(() => {
    if (nextExpiration === null) return;
    const timer = window.setTimeout(() => setClockNow(Date.now()), Math.max(0, nextExpiration - Date.now()));
    return () => window.clearTimeout(timer);
  }, [nextExpiration]);

  const currentGamerPower = useMemo(() => ({ ...gamerPower, offers: gamerPower.offers.filter(offer => isOfferAvailable(offer, clockNow)) }), [gamerPower, clockNow]);
  const currentCheapShark = useMemo(() => ({ ...cheapShark, offers: cheapShark.offers.filter(offer => isOfferAvailable(offer, clockNow)) }), [cheapShark, clockNow]);
  const currentEpicGames = useMemo(() => ({ ...epicGames, offers: epicGames.offers.filter(offer => isOfferAvailable(offer, clockNow)) }), [epicGames, clockNow]);
  const allValidGroups = useMemo(() => groupDuplicateOffers([...currentGamerPower.offers, ...currentCheapShark.offers, ...currentEpicGames.offers]), [currentGamerPower.offers, currentCheapShark.offers, currentEpicGames.offers]);
  const groups = useMemo(() => sortOfferGroups(filterOfferGroups(allValidGroups, { query, category, platform }), sort),
    [allValidGroups, category, platform, query, sort]);
  const detailGroup = detailKey ? allValidGroups.find(group => group.key === detailKey) : undefined;

  const commitPersonalData = (next: LocalPersonalData) => {
    setPersonalData(next);
    setStorageAvailable(savePersonalData(next));
  };

  const deliverNotifications = (events: LocalNotification[], base: LocalPersonalData) => {
    const supported = typeof Notification !== 'undefined';
    const ready = base.notificationsEnabled && supported && Notification.permission === 'granted';
    const unseen = ready ? unseenNotifications(events, base.sentNotificationIds).filter(event => !deliveredEvents.current.has(event.id)) : [];
    const next = unseen.length ? { ...base, sentNotificationIds: recordSentNotifications(base.sentNotificationIds, unseen) } : base;
    if (next !== personalData) commitPersonalData(next);
    for (const event of unseen) {
      deliveredEvents.current.add(event.id);
      try { new Notification(event.title, { body: event.body, tag: event.id }); } catch { /* Notification support can disappear while the app is open. */ }
    }
  };

  useEffect(() => {
    if (!cheapShark.checkedAt || cheapShark.loading || cheapShark.error) return;
    const recorded = recordObservedPrices(personalData.priceObservations, allValidGroups, cheapShark.checkedAt);
    if (!recorded.changed) return;
    const followedKeys = new Set(personalData.followed.flatMap(game => { const match = matchesSavedGame(game, allValidGroups); return match ? [match.key] : []; }));
    deliverNotifications(recorded.drops.filter(event => event.gameKey && followedKeys.has(event.gameKey)), { ...personalData, priceObservations: recorded.history });
  }, [cheapShark.checkedAt, cheapShark.loading, cheapShark.error, allValidGroups]);

  useEffect(() => {
    if (gamerPower.loading || cheapShark.loading) return;
    const captured = captureNewFreeOffers(personalData.knownFreeOfferIds, personalData.followed, allValidGroups);
    if (!captured.changed) return;
    const followedKeys = new Set(personalData.followed.map(game => game.gameKey));
    deliverNotifications(captured.events.filter(event => event.gameKey && followedKeys.has(event.gameKey)), { ...personalData, knownFreeOfferIds: captured.known });
  }, [gamerPower.checkedAt, gamerPower.loading, cheapShark.checkedAt, cheapShark.loading]);

  useEffect(() => {
    if (!detailGroup) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setDetailKey(null); };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [detailGroup]);
  const featuredGroup = allValidGroups[0];
  const featured = featuredGroup?.primary;
  const browseCategory = (value: string) => {
    setActiveView('discover');
    setDetailKey(null);
    setQuery('');
    setPlatform('All platforms');
    setCategory(value);
    const offersSection = document.getElementById('offers');
    if (typeof offersSection?.scrollIntoView === 'function') offersSection.scrollIntoView({ behavior: 'smooth' });
  };
  const clearFilters = () => { setQuery(''); setCategory('All offers'); setPlatform('All platforms'); };
  const navigate = (view: 'discover' | PersonalView | 'settings' | 'steam-releases') => { setDetailKey(null); setActiveView(view); };

  const isSaved = (key: string) => { const group = allValidGroups.find(item => item.key === key); return !!group && personalData.wishlist.some(entry => matchesSavedGame(entry, [group])); };
  const isFollowed = (key: string) => { const group = allValidGroups.find(item => item.key === key); return !!group && personalData.followed.some(entry => matchesSavedGame(entry, [group])); };
  const toggleWishlist = (group: OfferGroup) => commitPersonalData({ ...personalData, wishlist: toggleSavedGame(personalData.wishlist, group) });
  const toggleFollowed = (group: OfferGroup) => {
    const savedEntry = personalData.followed.find(entry => matchesSavedGame(entry, [group]));
    const removing = Boolean(savedEntry);
    const knownFreeOfferIds = { ...personalData.knownFreeOfferIds };
    if (removing && savedEntry) delete knownFreeOfferIds[savedEntry.gameKey];
    else knownFreeOfferIds[group.key] = group.offers.filter(offer => ['Free Game', 'Giveaway'].includes(classifyOffer(offer))).map(offer => offer.id);
    commitPersonalData({ ...personalData, followed: toggleSavedGame(personalData.followed, group), knownFreeOfferIds });
  };
  const removePersonalGame = (view: PersonalView, entry: SavedGame) => commitPersonalData({
    ...personalData, [view]: personalData[view].filter(saved => saved.gameKey !== entry.gameKey),
  });
  const enableNotifications = async () => {
    if (typeof Notification === 'undefined') { setNotificationMessage('This browser does not support notifications.'); return; }
    try {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') {
        commitPersonalData({ ...personalData, notificationsEnabled: true });
        setNotificationMessage('Notifications enabled. Alerts are delivered while FREELOOT is open.');
      } else {
        commitPersonalData({ ...personalData, notificationsEnabled: false });
        setNotificationMessage(permission === 'denied' ? 'Notifications are blocked in browser settings.' : 'Notification permission was not granted.');
      }
    } catch { setNotificationMessage('The browser could not request notification permission.'); }
  };
  const disableNotifications = () => {
    commitPersonalData({ ...personalData, notificationsEnabled: false });
    setNotificationMessage('Notifications are disabled.');
  };
  const clearLocalData = () => {
    if (!window.confirm('Clear wishlist, followed games, price observations and notification settings from this browser?')) return;
    const removed = clearPersonalData();
    setPersonalData(emptyPersonalData());
    setStorageAvailable(removed);
    setNotificationMessage(removed ? 'Local FREELOOT data cleared.' : 'Browser storage could not be cleared; saved data may return after reload.');
    deliveredEvents.current.clear();
  };

  return <>
    <header className="site-header">
      <a className="brand" href="#top" aria-label="FREELOOT home"><span className="logo">F</span>REE<span>LOOT</span></a>
      <nav className="main-nav" aria-label="Main navigation">
        <a className={activeView === 'discover' ? 'active' : ''} href="#offers" onClick={() => navigate('discover')}>Discover</a>
        <button onClick={() => browseCategory('Free Game')}>Free Epic Games</button>
        <button onClick={() => browseCategory('Giveaway')}>Giveaways</button>
        <button onClick={() => browseCategory('Discount')}>Deals</button>
        <button className={activeView === 'steam-releases' ? 'active' : ''} onClick={() => navigate('steam-releases')}>New Steam Free Games</button>
        <button className={activeView === 'wishlist' ? 'active' : ''} onClick={() => navigate('wishlist')}>Wishlist{personalData.wishlist.length > 0 && <small>{personalData.wishlist.length}</small>}</button>
        <button className={activeView === 'followed' ? 'active' : ''} onClick={() => navigate('followed')}>Followed{personalData.followed.length > 0 && <small>{personalData.followed.length}</small>}</button>
        <button className={activeView === 'settings' ? 'active' : ''} onClick={() => navigate('settings')}>Settings</button>
      </nav>
      <label className="header-search">⌕<input aria-label="Search offers" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search games and offers" /></label>
      <span className="live-indicator"><i /> LIVE</span>
    </header>

    <main id="top" className="storefront">
      <aside className="discovery-rail" aria-label="Offer navigation">
        <div className="rail-block"><span className="rail-label">DISCOVER</span>
          <button className={category === 'All offers' ? 'selected' : ''} onClick={() => browseCategory('All offers')}>✦ <span>All offers</span></button>
          <button className={category === 'Free Game' ? 'selected' : ''} onClick={() => browseCategory('Free Game')}>▣ <span>Free games</span></button>
          <button className={category === 'DLC / In-game content' ? 'selected' : ''} onClick={() => browseCategory('DLC / In-game content')}>◈ <span>DLC / in-game</span></button>
          <button className={category === 'Discount' ? 'selected' : ''} onClick={() => browseCategory('Discount')}>％ <span>Deals</span></button>
        </div>
        <div className="rail-block"><span className="rail-label">PLATFORMS</span>
          {platforms.map(item => <button key={item} className={platform === item ? 'selected' : ''} onClick={() => setPlatform(item)}><span className="platform-dot" /><span>{item}</span></button>)}
        </div>
        <div className="rail-note"><span className="live-dot" />Live data from independent providers</div>
      </aside>

      <div className="store-content">
        <section className="welcome-strip">
          <div><span className="section-kicker">YOUR NEXT FAVORITE STARTS HERE</span><h1>Good games.<br /><em>Better finds.</em></h1><p>Live giveaways and game deals from GamerPower, CheapShark and Epic Games Store.</p></div>
          <div className="welcome-mark" aria-hidden="true"><div className="mark-ring ring-one" /><div className="mark-ring ring-two" /><span>F</span><b>FREE<br />TO PLAY</b></div>
        </section>

        {activeView === 'discover' && <>
        <section className="featured-section" aria-label="Featured spotlight">
          <div className="section-bar"><div><span className="section-kicker">FEATURED FROM THE LIVE FEED</span><h2>{featured ? 'Spotlight' : 'Explore the feed'}</h2></div><span className="live-count"><i />{gamerPower.loading || cheapShark.loading || epicGames.loading ? 'Checking live sources' : `${allValidGroups.length} DISTINCT OFFERS`}</span></div>
          {gamerPower.error && cheapShark.error && epicGames.error && !featured
            ? <div className="feature-empty error"><h2>Live feed unavailable</h2><p>{gamerPower.error}</p><p>Retry controls and source status are below.</p></div>
            : (gamerPower.loading || cheapShark.loading || epicGames.loading) && !featured
              ? <div className="feature-empty"><div className="skeleton-art" /><div><span className="section-kicker">LOADING LIVE OFFERS</span><h2>Finding the next drop…</h2><p>Checking GamerPower for current giveaways.</p></div></div>
              : featured
                ? <article className="feature-hero">
                  <div className="feature-backdrop" style={featured.image ? { backgroundImage: `linear-gradient(90deg,rgba(8,15,25,.98) 0%,rgba(8,15,25,.78) 44%,rgba(8,15,25,.14) 100%),linear-gradient(0deg,rgba(8,15,25,.62),transparent 60%),url("${featured.image}")` } : undefined} />
                  <div className="feature-copy"><div className="offer-meta"><span className={`offer-kind ${offerLabelClass(featured)}`}>{offerLabel(featured)}</span><span>{featured.source}</span></div><h2>{featured.title}</h2><p>{featured.description}</p><div className="feature-platforms">{featured.platforms.map(value => <span key={value}>{value}</span>)}</div>{featured.price && <div className="feature-price"><strong>{featured.price}</strong>{featured.priceOriginal && featured.discount && <del>{featured.priceOriginal}</del>}{featured.discount && <span>{featured.discount}</span>}</div>}{featured.endDate && parseOfferExpiration(featured.endDate) !== undefined && <p className="feature-date">Offer ends {featured.endDate}</p>}{featuredGroup && featuredGroup.offers.length > 1 && <div className="feature-related">Also available from {featuredGroup.offers.filter(offer => offer.id !== featured.id).map(offer => <a key={offer.id} href={offer.url} target="_blank" rel="noopener noreferrer">{offer.source} ↗</a>)}</div>}<button className="details-button hero-details" onClick={() => featuredGroup && setDetailKey(featuredGroup.key)}>Details & compare</button><a className="claim-button" href={featured.url} target="_blank" rel="noopener noreferrer">View offer <span>↗</span></a></div>
                  <span className="feature-index">LIVE OFFER / 01</span>
                </article>
                : <div className="feature-empty"><div className="empty-emblem">F</div><div><span className="section-kicker">A GOOD PLACE TO START</span><h2>Discover something free.</h2><p>No current valid offer is available from the active sources.</p></div></div>}
        </section>

        <DiscoveryShelves groups={allValidGroups} loading={gamerPower.loading || cheapShark.loading || epicGames.loading} onDetails={setDetailKey} priceHistory={personalData.priceObservations} isSaved={isSaved} isFollowed={isFollowed} onWishlist={toggleWishlist} onFollow={toggleFollowed} />

        <section id="offers" className="offers-section">
          <div className="section-bar"><div><span className="section-kicker">BROWSE THE DROP</span><h2>Find your next favorite</h2></div><span className="result-count">{groups.length} MATCHING GAMES / OFFERS</span></div>
          <div className="toolbar">
            <label className="platform-filter"><span>CATEGORY</span><select aria-label="Category" value={category} onChange={event => setCategory(event.target.value)}>{categories.map(value => <option key={value}>{value}</option>)}</select></label>
            <label className="platform-filter"><span>PLATFORM</span><select aria-label="Platform" value={platform} onChange={event => setPlatform(event.target.value)}>{platforms.map(value => <option key={value}>{value}</option>)}</select></label>
            <label className="sort-filter"><span>SORT BY</span><select aria-label="Sort offers" value={sort} onChange={event => setSort(event.target.value)}><option>Recommended</option><option>Title A–Z</option><option>Largest discount</option><option>Lowest price</option></select></label>
            <button className="clear-filters" onClick={clearFilters}>Clear filters</button>
          </div>
          {(gamerPower.error || cheapShark.error || epicGames.error) && <div className="feed-notice" role="status">{gamerPower.error && <>GamerPower is unavailable. </>}{cheapShark.error && <>CheapShark is unavailable. </>}{epicGames.error && <>Epic Games Store is unavailable. </>}See the source status below to retry; offers from other sources remain available.</div>}
          {groups.length > 0
            ? <div className="offer-grid">{groups.slice(0, 18).map(group => <OfferGroupCard key={group.key} group={group} onDetails={() => setDetailKey(group.key)} priceHistory={personalData.priceObservations} saved={isSaved(group.key)} followed={isFollowed(group.key)} onWishlist={() => toggleWishlist(group)} onFollow={() => toggleFollowed(group)} />)}</div>
            : gamerPower.loading || cheapShark.loading || epicGames.loading
              ? <div className="offer-empty" role="status">Loading live offers…</div>
              : <div className="offer-empty" role="status"><span className="empty-emblem">⌕</span><h3>No matching offers</h3><p>Try a different title or clear your filters.</p><button className="claim-button" onClick={clearFilters}>Clear search and filters</button></div>}
        </section></>}

        {(activeView === 'wishlist' || activeView === 'followed') && <PersonalGamesPage view={activeView} entries={activeView === 'wishlist' ? personalData.wishlist : personalData.followed} groups={allValidGroups} waiting={gamerPower.loading || cheapShark.loading || epicGames.loading} unavailable={Boolean(gamerPower.error || cheapShark.error || epicGames.error)} priceHistory={personalData.priceObservations} isSaved={isSaved} isFollowed={isFollowed} onDetails={setDetailKey} onWishlist={toggleWishlist} onFollow={toggleFollowed} onRemove={entry => removePersonalGame(activeView, entry)} />}

        {activeView === 'settings' && <SettingsPage enabled={personalData.notificationsEnabled} message={notificationMessage} storageAvailable={storageAvailable} onEnable={() => void enableNotifications()} onDisable={disableNotifications} onClear={clearLocalData} />}

        {activeView === 'steam-releases' && <SteamReleasesPage query={query} />}

        <section className="sources-section" id="sources"><div className="section-bar"><div><span className="section-kicker">TRANSPARENT SOURCES</span><h2>Where offers come from</h2></div></div><ProviderPanel name="GamerPower" data={currentGamerPower} /><ProviderPanel name="CheapShark" data={currentCheapShark} /><ProviderPanel name="Epic Games Store" data={currentEpicGames} /></section>
        <footer className="site-footer"><a className="brand" href="#top"><span className="logo">F</span>REE<span>LOOT</span></a><p>Offers come from third-party sources and can change or expire. Check the source before claiming.</p><span>FREELOOT © 2026</span></footer>
      </div>
    </main>
    {detailGroup && <GameDetailPanel group={detailGroup} onClose={() => setDetailKey(null)} now={clockNow} saved={isSaved(detailGroup.key)} followed={isFollowed(detailGroup.key)} onWishlist={() => toggleWishlist(detailGroup)} onFollow={() => toggleFollowed(detailGroup)} priceHistory={personalData.priceObservations} />}
  </>;
}

export default App;
