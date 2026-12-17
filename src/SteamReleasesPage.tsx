import { useEffect, useMemo, useState } from 'react';
import { filterSteamReleases, fetchSteamReleases, SteamReleaseRequestError, type SteamRelease, type SteamReleaseWindow } from './steamReleases';

type ReleaseState = { loading: boolean; error: string | null; releases: SteamRelease[]; checkedAt: number | null; retryAt: number | null };

function releaseTimestamp(value: number | null) {
  return value ? new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Not checked yet';
}

function SteamReleaseCard({ release }: { release: SteamRelease }) {
  const [brokenImage, setBrokenImage] = useState(false);
  const labelClass = release.kind === 'Free to Play' ? 'permanent' : release.kind.toLowerCase().replace(/ /g, '-');
  return <article className="steam-release-card">
    <a className="steam-release-art" href={release.steamUrl} target="_blank" rel="noopener noreferrer" aria-label={`Open ${release.title} on Steam`}>
      {release.image && !brokenImage
        ? <img src={release.image} alt={`${release.title} Steam artwork`} loading="lazy" onError={() => setBrokenImage(true)} />
        : <div className="art-fallback"><span>F</span><small>ARTWORK UNAVAILABLE</small></div>}
      <span className={`steam-release-label ${labelClass}`}>{release.kind}</span>
    </a>
    <div className="steam-release-info">
      <div className="steam-release-meta"><span>STEAM</span><time dateTime={release.releaseDate}>Released {new Date(release.releaseDate).toLocaleDateString()}</time></div>
      <h3 title={release.title}>{release.title}</h3>
      <p className="steam-release-description">{release.description || 'Steam has not supplied a short description for this listing.'}</p>
      <div className="steam-release-genres">{release.genres.length ? release.genres.map(genre => <span key={genre}>{genre}</span>) : <span>Genre not supplied</span>}</div>
      {release.promotionEndsAt && <p className="steam-promotion-end">Promotion ends {new Date(release.promotionEndsAt).toLocaleString()}</p>}
      <a className="claim-button steam-store-link" href={release.steamUrl} target="_blank" rel="noopener noreferrer">Open Steam store <span>↗</span></a>
    </div>
  </article>;
}

function formatWait(milliseconds: number) { return `${Math.ceil(milliseconds / 1000)}s`; }

export default function SteamReleasesPage({ query }: { query: string }) {
  const [state, setState] = useState<ReleaseState>({ loading: true, error: null, releases: [], checkedAt: null, retryAt: null });
  const [days, setDays] = useState<SteamReleaseWindow>(7);
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const controller = new AbortController();
    setState(current => ({ ...current, loading: true, error: null }));
    fetchSteamReleases(controller.signal)
      .then(result => setState({ loading: false, error: null, releases: result.releases, checkedAt: result.checkedAt, retryAt: null }))
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === 'AbortError') return;
        const retryAfter = error instanceof SteamReleaseRequestError ? error.retryAfterMs : undefined;
        setState(current => ({ ...current, loading: false, error: error instanceof Error ? error.message : 'Steam release check failed.', retryAt: retryAfter && retryAfter > 0 ? Date.now() + retryAfter : null }));
      });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    if (!state.retryAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [state.retryAt]);

  const nextPromotionEnd = useMemo(() => state.releases.map(release => release.promotionEndsAt ? Date.parse(release.promotionEndsAt) : NaN)
    .filter(timestamp => Number.isFinite(timestamp) && timestamp > now)
    .reduce<number | null>((nearest, timestamp) => nearest === null || timestamp < nearest ? timestamp : nearest, null), [now, state.releases]);
  useEffect(() => {
    if (nextPromotionEnd === null) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, nextPromotionEnd - Date.now()));
    return () => window.clearTimeout(timer);
  }, [nextPromotionEnd]);

  const retryWait = state.retryAt ? Math.max(0, state.retryAt - now) : 0;
  const visibleReleases = useMemo(() => {
    const matches = filterSteamReleases(state.releases, days, now);
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return normalizedQuery ? matches.filter(release => `${release.title} ${release.description ?? ''} ${release.genres.join(' ')}`.toLocaleLowerCase().includes(normalizedQuery)) : matches;
  }, [days, now, query, state.releases]);

  const retry = () => { if (!state.loading && retryWait === 0) setAttempt(value => value + 1); };

  return <section className="steam-releases-page" aria-label="New Free Releases">
    <header className="steam-releases-heading">
      <div><span className="section-kicker">STEAM · VERIFIED LIVE DATA</span><h2>New Free Releases</h2><p>Recently released Steam games and playable content available free right now.</p></div>
      <div className="steam-releases-checked">LAST CHECKED <strong>{releaseTimestamp(state.checkedAt)}</strong></div>
    </header>
    <div className="steam-release-toolbar" aria-label="Release date range">
      <span>RELEASED WITHIN</span>
      <button type="button" className={days === 7 ? 'selected' : ''} aria-pressed={days === 7} onClick={() => setDays(7)}>7 days</button>
      <button type="button" className={days === 30 ? 'selected' : ''} aria-pressed={days === 30} onClick={() => setDays(30)}>30 days</button>
      <span className="steam-release-count">{visibleReleases.length} {visibleReleases.length === 1 ? 'LISTING' : 'LISTINGS'}</span>
    </div>
    {state.loading && <div className="steam-release-state" role="status">Checking new Steam releases…</div>}
    {!state.loading && state.error && <div className="steam-release-state error" role="alert"><div><strong>Steam releases are unavailable</strong><p>{state.error}</p>{retryWait > 0 && <span aria-live="polite">Retry available in {formatWait(retryWait)}</span>}</div><button className="details-button" onClick={retry} disabled={retryWait > 0}>{retryWait > 0 ? `Retry in ${formatWait(retryWait)}` : 'Retry Steam releases'}</button></div>}
    {!state.loading && !state.error && visibleReleases.length === 0 && <div className="steam-release-state" role="status"><strong>{query.trim() ? 'No matching Steam releases' : 'No verified free releases in this period'}</strong><p>{query.trim() ? 'Try another search.' : 'Steam has not supplied any qualifying listings in this date range. Try 30 days or check again later.'}</p></div>}
    {!state.loading && !state.error && visibleReleases.length > 0 && <div className="steam-release-grid">{visibleReleases.map(release => <SteamReleaseCard key={release.appId} release={release} />)}</div>}
    <p className="steam-release-attribution">Steam store data and artwork are provided by <a href="https://store.steampowered.com/" target="_blank" rel="noopener noreferrer">Steam</a>. Release availability and free status can change; confirm details on the official Steam store page. Review scores are not included because Steam’s new-release response does not provide review counts or ratings.</p>
  </section>;
}
