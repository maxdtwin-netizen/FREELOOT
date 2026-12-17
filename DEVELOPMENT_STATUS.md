# Development status

## Phase 2 — Milestone 3: game intelligence (2026-12-17)

### Provider review and decision

- RAWG was evaluated first. Its current API page requires an API key on every request and lists the Free plan as personal/hobby, non-commercial, up to 20,000 requests per month, with an active RAWG backlink on every page using its data or images ([RAWG API page](https://rawg.io/apidocs)).
- RAWG's API-specific terms also describe free commercial use under 20,000 monthly requests and below 100,000 monthly active users / 500,000 page views, while the current plan page says non-commercial only. Because the terms differ, FREELOOT's intended use is not established, and the API key must be sent to the browser, the plan was not enabled. RAWG's [account terms](https://rawg.io/terms) say account registration has no fee, but the reviewed material did not establish whether API-key registration requires payment-card details.
- RAWG's docs require a key but do not document successful browser CORS behavior. A current third-party browser review reports the preflight succeeds but missing/invalid-key responses lack CORS headers; no valid-key response was tested here ([browser CORS review](https://cors.dev/guides/free-video-game-api)). Adding a key to a Vite environment variable would still embed it in the public client bundle and request URL. No private credential, proxy, backend, or RAWG image/data integration was added.
- No metadata provider is selected for this milestone. IGDB was not considered for integration because the requested approach excludes confidential Twitch credentials and a backend.

### Implemented with existing provider data

- Added an accessible game detail and offer-comparison dialog, opened from an offer title, card button, or featured spotlight. It shows genuine provider artwork, GamerPower description where present, provider offer type, known platforms, CheapShark release date when supplied, and all currently valid grouped offers with real prices, discounts, attribution and safe source links.
- Missing genre, developer, publisher, release date, or official website fields are explicitly shown as unavailable. CheapShark `releaseDate` is mapped from its documented Unix-seconds value; it is not used as an expiration. CheapShark deal ratings are not presented as game popularity. No trending or player-count labels were added.
- The comparison is sourced from the existing valid duplicate group, prioritizes free claims, preserves links, and re-evaluates offer validity while the dialog remains open. Existing expiration filtering and conservative matching by normalized title plus available Steam/CheapShark identifiers remain intact.
- There are no external metadata lookups in this implementation, so metadata request caching and RAWG attribution rendering are not applicable. Existing provider requests remain independent; a provider failure does not invalidate offers from the other provider.

### Verification

- `npm run typecheck`: PASS (exit 0).
- `npm test`: PASS — 4 files, 40/40 tests.
- `npm run build`: PASS (exit 0; Vite 6.4.6 generated production assets).
- `npm audit`: PASS — 0 vulnerabilities (host-network audit).
- Automated tests cover provider ID/title matching and wrong-match prevention (including similar titles, editions, DLC/access separation), missing metadata, existing provider failure isolation, comparison details, safe provider links, and expiration-aware comparison. No live metadata API or valid-key RAWG browser request was run.

### Limitations

- Genre, developer/publisher, official website and screenshots are not supplied by the active provider adapters. RAWG remains a possible later provider only after confirming the applicable free-use terms, card-free key registration, valid-key browser CORS, and a safe key-handling approach.
- Since RAWG was not integrated, there is no successful metadata-response cache to exercise. Current provider-derived profile data uses React's in-memory memoized feed/group calculations, not a separate metadata lookup cache.

## Phase 2 — Milestone 2: offer quality and discovery (2026-12-17)

### Implemented

- Added `src/offerDiscovery.ts` as a pure classification, grouping, filtering and sorting layer. It receives offers only after the existing expiration/availability filter, so expired entries cannot reach the spotlight, duplicate groups, discovery shelves or feed.
- Duplicate matching normalizes letter case, punctuation, spacing, and known trailing platform/key-giveaway labels, then requires an exact remaining title match. Edition wording remains significant. DLC and beta/access promotions are kept separate from base-game offers. Conflicting CheapShark `gameID` or Steam app IDs prevent a merge; these provider identifiers are retained from adapter responses.
- Duplicate groups preserve every included provider offer and safe URL. A source-classified free game or giveaway is chosen ahead of a paid discount as the primary card action; alternate provider links remain visible on the card and spotlight.
- Classification uses actual data: GamerPower `Game` defaults to Giveaway unless the title/description explicitly says free-to-keep/keep-forever; `DLC`/`Loot` maps to DLC / in-game content; `Beta`, `Early Access`, or `Playtest` maps to access promotion. CheapShark records with a zero current price and positive original price are labeled as free promotions, not permanent free games. A discount percentage is calculated only when actual current and original prices establish a reduction.
- Added Featured Offers, Free Games, Giveaways, and Best Deals shelves. Shelves are populated only by matching valid classifications and show explicit empty messages when no matching offer exists. Best Deals ranks by computed discount. Main discovery retains search/category/platform filters and adds largest-discount and lowest-price sorts.
- Preserved both provider adapters, live configuration, safe external links/artwork, and expiration filtering. No dependency or service was added.

### Verification

- `npm run typecheck`: PASS (exit 0).
- `npm test`: PASS — 4 files, 38/38 tests.
- `npm run build`: PASS (exit 0; Vite 6.4.6 generated production assets).
- `npm audit`: PASS — 0 vulnerabilities (host-network audit).
- Automated fixtures cover cross-provider duplicates, similar names and editions, DLC/access separation, conflicting provider identifiers, free-versus-paid prioritization and retained links, classifications, empty shelves, filtered/expired records, and filter/search behavior. These are unit/component tests using mocked provider responses, not new live API verification.

### Limitations

- GamerPower exposes giveaway types and text, but does not provide a dedicated “permanent free” field in the adapter's documented response schema. To avoid false claims, its Game records remain Giveaways unless the actual title/description clearly identifies a free-to-keep/permanent offer; this can leave the Free Games shelf empty.
- Cross-provider IDs are not directly comparable: GamerPower IDs and CheapShark game IDs are provider-specific. Exact normalized-title matching is intentionally conservative and avoids fuzzy matching; equivalent titles with substantially different wording may remain separate. CheapShark Steam app IDs and game IDs are used to reject conflicting same-title records where both are present.
- No live provider request or browser visual inspection was repeated for this milestone. Current provider integration remains the previously verified implementation; the new classification and grouping behavior is covered by automated tests.
- Provider prices and availability can change between fetch and click; users should confirm the offer on its source page.

## Expired-offer filtering (2026-12-17)

### Implemented

- GamerPower records retain the provider's `end_date` and `status` fields. Offers whose parsed end time is at or before the current time, or whose status explicitly says Expired, Ended, Inactive, or Unavailable, are filtered before the spotlight, feed, counts, filters, search, and sort.
- GamerPower's documented `end_date` form (`YYYY-MM-DD HH:mm:ss`) is parsed as UTC. Unknown/missing (`N/A`) or invalid timestamps are not treated as expiration. Invalid dates are also omitted from the user-facing end-date label.
- CheapShark deal records do not include an expiration timestamp. Its documented `isOnSale` 0/1 flag is mapped; an explicit false/off-sale record is excluded. Records without an expiry or availability flag remain available. Release and last-change timestamps are not used as expirations.
- A one-shot timer targets the nearest future expiry and re-evaluates the feed at that boundary, removing expired entries without requiring a refresh. New provider fetch results are filtered immediately.
- Both source status counts now reflect valid offers. Featured selection and all discovery operations derive from that same valid set.

### Verification for this change

- `npm run typecheck`: PASS (exit 0).
- `npm test`: PASS — 3 files, 28/28 tests (including date boundary, invalid/missing dates, explicit statuses, both adapter flags, filtering before spotlight/counts, and in-page expiry).
- `npm run build`: PASS (exit 0; Vite 6.4.6 generated production assets).
- `npm audit`: PASS — 0 vulnerabilities. The restricted network attempt could not resolve the npm audit endpoint; reran once with host network access and received a clean audit.

### Provider field references

- GamerPower response `end_date` is the expiration date/time, and response `status` values include Active/Expired. The captured field reference also describes the timestamp format as `YYYY-MM-DD HH:MM:SS` ([GamerPower response field reference](https://apisscore.com/api/gamerpower/)).
- CheapShark's official docs say deal entries can exist at full price, expose an `onSale` query filter, represent boolean fields as 0/1, and list release/last-change timestamps as ordinary date fields; no deal expiration field is documented ([CheapShark API docs](https://apidocs.cheapshark.com/)). The adapter therefore uses `isOnSale` only as explicit current-sale availability, not as a timestamp.


## Phase 2 — Milestone 1 storefront and CheapShark reactivation

### Completed

- Redesigned the existing React storefront with a dark gaming-marketplace header/navigation, search, discovery/platform rail, live spotlight, filtering/sorting toolbar, image-led cards, and separate source status panels.
- GamerPower and CheapShark now load independently and their offers are combined in discovery. Each provider keeps separate loading, error, retry countdown, disabled-state rendering, checked time, and failure recovery.
- CheapShark sale price and savings are displayed from its response. Its deal redirect URLs are encoded and HTTPS-checked; its artwork is only accepted from HTTPS image URLs. Invalid savings values are omitted rather than rendered as `NaN`.
- CheapShark remains a one-page, 30-deal browser request using the browser's native User-Agent; no custom forbidden User-Agent, backend, proxy, paid service, or new dependency was added.
- User confirmed CheapShark permits browser-native User-Agent usage for FREELOOT. This supersedes the earlier precautionary disablement.
- Offers and images come from provider responses only. No fake deals or prices were added. Missing/broken card images use an in-app fallback. External links use `target="_blank"` and `rel="noopener noreferrer"`.
- Existing provider adapters, cancellation/timeouts, Retry-After handling, filters, source attribution and checked timestamps remain in place.

### Browser/live verification (2026-12-17)

- Used the running FREELOOT Vite app in host Chrome. Both sources loaded in the browser; the page showed 110 GamerPower offers and 30 CheapShark deals (140 combined before filters). CheapShark results were filtered to 30 deals.
- CheapShark offer cards visibly showed live artwork, `DEAL`, `CheapShark`, `PC`, sale prices, and savings from the API response.
- Followed the first CheapShark redirect in Chrome. The browser reached CheapShark's redirect endpoint, which forwarded to a Gamesplanet offer URL (`us.gamesplanet.com/...?...ref=cheapshark`). Gamesplanet then displayed a Cloudflare browser verification page. The redirect path worked through to the retailer; the retailer page beyond its verification was not tested.
- A browser page check confirmed offer redirect URL construction. The images were visibly rendered in the live CheapShark cards.
- CheapShark's response is parsed in the browser and offers displayed, confirming browser request/CORS compatibility in this environment. No separate DevTools network panel capture of HTTP status/CORS headers was made during this pass; prior direct live checks are recorded below.

### Automated coverage

- `tests/App.test.tsx` covers category/platform filtering, sorting, clearing, search/empty state, fetching both providers, CheapShark price/discount display, per-provider retry countdown, independent provider failure/recovery, safe links, and the featured link following the selected offer.
- `tests/api.test.ts` covers CheapShark redirect encoding, safe/unsafe artwork, missing/invalid savings, HTTP errors and Retry-After. The existing GamerPower/adapter coverage remains.
- Latest test run: 2 files, 16/16 tests passed.
- Component tests use mocks only as test fixtures; they are not live API evidence.

### Final command results for this turn

- `npm run typecheck`: PASS (exit 0).
- `npm test -- --reporter=dot`: PASS — 2 files, 16/16 tests.
- `npm run build`: PASS (exit 0; Vite production bundle generated).
- `npm audit`: PASS — 0 vulnerabilities (host-network audit).

### Remaining limitations

- Gamesplanet's destination page challenged the browser with Cloudflare verification, so its offer page content could not be inspected beyond the final URL.
- Automated browser instrumentation did not capture a network-panel HTTP status or CORS response headers for CheapShark. The actual browser page successfully fetched and displayed 30 CheapShark offers.
- A separate API request verified the live endpoint previously (HTTP 200 with a descriptive User-Agent; HTTP 400 without one). The present browser request uses the standard browser-generated User-Agent and the user has confirmed its usage is permitted.
- No backend or additional feature milestone was started.

## Earlier Phase 1 provider verification

- GamerPower: previously verified through real Windows Chrome and direct request; returned HTTP 200, JSON array data and browser-readable CORS response.
- CheapShark: prior direct requests returned HTTP 200 with descriptive User-Agent and HTTP 400 without it. It was disabled pending permission clarification; the user has now confirmed browser-native User-Agent usage is permitted, and it has been re-enabled.
- The CheapShark adapter uses the provider redirect endpoint and validates external URLs as HTTPS. No paid integration or proxy is used.
- Browser User-Agent compliance is based on the user's confirmation.

## Phase 1 status

Phase 1 was completed previously. Mobile remains out of scope. Phase 2 Milestone 4 personalization is implemented, followed by the Free Games discovery correction documented below. No later milestone has started.

## Phase 2 — Milestone 4: personalization (2026-12-17)

### Implemented

- Added Wishlist and Followed Games navigation. Offer cards and the game detail comparison panel both expose stateful save/follow buttons. Wishlist entries persist locally, are deduplicated, can be removed, and remain visible with a clear no-current-offer message when every matching offer expires or disappears.
- Saved-game matching reuses the existing exact normalized title and provider identity rules. It tolerates a provider identifier arriving after the initial fetch changes the internal group key, while rejecting conflicting Steam app IDs or CheapShark game IDs. No fuzzy title matching was added.
- Added local CheapShark price observations on successful fetches, retaining up to 10 observations per series and 1,000 overall. A reduction is shown only when FREELOOT previously recorded a higher price for the same game identity, store and currency. The UI includes the prior observation date; price history is never inferred from provider “original price” values.
- Added optional notifications from Settings. The browser permission request only happens after an explicit enable action. Followed games can trigger alerts for a newly observed free offer or an observed price drop; persisted event IDs suppress duplicates. The interface states that alerts work only while FREELOOT is open.
- Added a confirmed local-data clear action and storage failure messages. Personalization data stays in `localStorage`; no account, backend, key or new dependency was introduced. Existing expiration filtering and independent provider handling remain active.
- Added artwork fallback behavior for saved games whose stored image is missing or fails to load. Updated the Vitest jsdom setup with deterministic local storage because Node 26's unavailable global storage otherwise masks jsdom storage.

### Verification

- `npm run typecheck`: PASS (exit 0).
- `npm test -- --reporter=dot`: PASS — 5 files, 54/54 tests.
- `npm run build`: PASS (exit 0; Vite 6.4.6 production bundle generated).
- `npm audit`: PASS — 0 vulnerabilities (host-network run). The restricted-network run could not resolve `registry.npmjs.org`.
- Tests cover local persistence, add/remove and duplicate prevention, exact matching after metadata changes, conflicting IDs, following/unfollowing, actual recorded price reduction, store/currency/game identity isolation, history caps and duplicate timestamps, free-offer notification baselining/deduplication, explicit permission requests, expired saved-offer state, confirmed clearing, malformed or blocked storage, and state updates within card/detail UI.

### Limitations / not tested in this milestone

- Browser visual inspection was not performed for this change. Automated tests use jsdom and mocked provider responses; they do not represent new live API verification.
- Price history begins when FREELOOT first observes a qualifying CheapShark price in this browser. Clearing browser data also clears that history. CheapShark's current adapter provides USD values; missing store IDs or prices are not compared.
- Notifications require browser support and permission, are delivered only while the app is open, and are not guaranteed while the browser is suspended or closed. Browser permission remains controlled by browser settings.

## Phase 2 — Free Games discovery correction (2026-12-17)

### Live data finding

- Read the live GamerPower `/api/giveaways` response: 110 records, with provider `type` counts of 21 `Game`, 82 `DLC`, 6 `Early Access`, and 1 `Other`. The `Game` records included examples such as `ANCIENT EVIL (IndieGala) Giveaway` (“Download ... for free”) and `MAFIA HOTEL (Epic Games) Giveaway` (“Claim ... for free”); neither response field states that a claimed game is permanently retained. GamerPower exposes the claim text, type, status and `end_date`, but no permanent-ownership boolean.
- The only current-response match for permanent/free-to-keep wording was a `DLC` offer for Untrusted credits. Its description says the *base game* is free to keep; it does not make the credits offer a base game. The existing DLC-first classification correctly keeps that record out of Free Games.
- Read CheapShark's live deals response with a descriptive User-Agent. Its deal records supply fields such as `salePrice`, `normalPrice`, `isOnSale`, `gameID`, and `storeID`; they do not establish license retention. A live `upperPrice=0` query returned 5 deals, including Courier of the Dead with `salePrice: 0.00`, `normalPrice: 6.99`, and `isOnSale: 1`. These are treated as free promotions/giveaways, not permanent free games.
- GamerPower also returned some `status: Active` records with past `end_date` values at the time checked. The existing expiration filter remains authoritative and removes those dated expired records; `N/A` expiry is still handled according to the existing availability rules.

### Changes

- Classification now requires explicit `free to keep`, `keep forever`, permanent ownership/copy wording **and** a GamerPower base-game type to label an offer `Free Game`. Generic “get/download/claim for free” copy remains a `Giveaway`. DLC classification takes priority even when its description mentions that the underlying game is free to keep.
- Free weekends, playtests and explicit beta access remain temporary access promotions. A generic `Early Access` category alone no longer implies a free access promotion; the actual text must indicate a playtest/access offer. The provider's `Beta` type remains explicit access evidence.
- Added a Free Promotions discovery shelf for current giveaways, free DLC/in-game content, and temporary access. Free Games retains a truthful empty state explaining that the active sources did not confirm permanent ownership.
- Featured Offers and all discovery shelves now use the same unfiltered, expiration-valid provider groups. Search/category/platform selections apply to the lower matching-offers feed, so an empty Free Games result cannot hide Giveaways, Free Promotions, Deals, or featured offers. Category navigation clears stale search/platform selections; shelf counts reflect all qualifying groups even though only the first three cards are shown.
- Added a guard around smooth scrolling so category navigation remains safe in environments without `scrollIntoView`.

### Verification

- Added classification tests using representative live GamerPower and CheapShark response examples, plus explicit permanent ownership, DLC, free-weekend, ambiguous giveaway, zero-price promotion, and discount cases.
- Added UI coverage confirming an empty Free Games shelf leaves Giveaway and Best Deals shelves visible and that other categories retain their matching feed behavior.
- The live API requests above were read-only and used real responses; automated tests separately use deterministic fixtures. No offers were fabricated, and no provider configuration or dependency changed.
- Final command results are listed in the following section.

### Final command results

- `npm run typecheck`: PASS (exit 0).
- `npm test`: PASS — 5 test files, 58/58 tests.
- `npm run build`: PASS (exit 0; Vite 6.4.6 production bundle generated).
- `npm audit`: PASS — 0 vulnerabilities (host-network run).
- Browser visual inspection was not performed for this focused fix; the category and section behavior was exercised through the automated jsdom component tests.


## Public beta deployment preparation (2026-12-17)

### Prepared

- Vite explicitly writes the production build to `dist/`; the root `netlify.toml` sets `npm run build`, `dist`, and a Node 22 build runtime.
- Added Netlify's SPA rewrite to `/index.html` and response security headers: CSP scoped to the app and its required provider/font origins, `nosniff`, frame denial, strict referrer policy, a limited Permissions Policy, and HSTS.
- Added `.gitignore` rules for dependencies, `dist`, `.netlify`, TS build metadata, and environment files. No `.env` file or environment variable usage was found; the secret-pattern scan reported no candidate keys. No debug logging or `dangerouslySetInnerHTML` use was found. Offer links use HTTPS validation/fixed CheapShark redirect construction and external links use `noopener noreferrer`.
- Updated `README.md` to reflect that both GamerPower and CheapShark are enabled and added [DEPLOYMENT.md](DEPLOYMENT.md) with setup, cost guardrails, deployment checks, and rollback steps.
- Both live API requests were tested over HTTPS with an `Origin` header: GamerPower and CheapShark returned HTTP 200 JSON with `Access-Control-Allow-Origin: *`. CheapShark's direct host request included a descriptive User-Agent. The deployed browser session also loaded live offers independently from both providers.
- Both providers remain enabled in `src/api.ts`; neither API uses a frontend secret. There are no production localhost URLs. The local-only `localhost` reference is the jsdom test origin; `0.0.0.0` is only the Vite development host setting.
- Wishlist, Followed Games, Settings, and price history use browser localStorage and therefore work per exact origin/browser profile. Notifications use browser permission and require a secure context; the deployed site is HTTPS.

### Git and route status

- GitHub: [public repository](https://github.com/maxdtwin-netizen/FREELOOT), branch `main`. The deployment source was pushed without force; `origin` points to this repository.
- Netlify Free plan: project `freeloot-gaming-deals`, connected to the repository's `main` branch with automatic publishing. The billing page confirmed the Free plan and stated that no payment information is needed; no card is saved.
- Live site: [https://freeloot-gaming-deals.netlify.app/](https://freeloot-gaming-deals.netlify.app/). The production deploy published successfully; an HTTPS HEAD check returned HTTP 200.
- The app currently has one document route, `/`. Its navigation views are React state, not deep URL routes. The Netlify fallback serves the app shell, but does not add direct `/wishlist`, `/followed`, or `/settings` routing.

### Verification

- `npm run typecheck`: PASS (exit 0).
- `npm test`: PASS — 5 files, 58/58 tests.
- `npm run build`: PASS (exit 0; Vite 6.4.6 generated `dist/index.html` and hashed JS/CSS assets).
- `npm audit`: PASS — 0 vulnerabilities (host-network run).
- `node --version`: `v26.15.0`; `npm --version`: `11.21.3`. Netlify is configured for Node 22; a Node 22 build was not run locally.
- Netlify CLI and a TOML parser are not installed; no dependencies were added. The Netlify config was reviewed statically but has not been validated by Netlify's own build tooling.
- Native Chrome loaded the deployed site. The visual desktop layout rendered; search for `ANCIENT EVIL` returned one match, the Steam platform filter combined with that search showed the expected no-match state, and clearing search/platform filters restored 108 offers. GamerPower and CheapShark independently completed and showed 92 and 30 live offers at check time. Wishlist persistence, notifications and Netlify response headers were not separately verified after deployment.

### Deployment readiness

The project is published and production-ready at [https://freeloot-gaming-deals.netlify.app/](https://freeloot-gaming-deals.netlify.app/), backed by the public GitHub repository at [https://github.com/maxdtwin-netizen/FREELOOT](https://github.com/maxdtwin-netizen/FREELOOT). Deployment uses the existing Netlify Free team; no payment details were requested or entered.


### Publishing verification (2026-12-17)

- `npm run typecheck`: PASS. `npm test`: PASS (5 files / 58 tests). `npm run build`: PASS (`dist/` produced). `npm audit`: PASS (0 vulnerabilities).
- GitHub's authenticated browser session showed the repository name was available; the public repository was created without auto-generated files and the existing `main` branch was pushed without force.
- Netlify confirmed the account was on Free and required no payment details. The connected `main` build used `npm run build` and `dist`, then published successfully.
- HTTPS returned HTTP 200. Chrome loaded the site and both live providers populated the feed (92 GamerPower / 30 CheapShark offers at check time). Search and platform filtering/reset were exercised on the deployed site.
- Remaining deployment checks: direct non-root SPA paths are not app routes; deployed wishlist persistence/notification behavior and response headers were not separately exercised.

## New Free Releases feature (2026-12-17)

### Implemented

- Added a separate **New Free** navigation view with 7-day and 30-day windows, newest-first order, the existing global search, Steam store links, image fallbacks, genres, release dates, descriptions, attribution, loading/error/empty states, retry controls, and Retry-After countdown handling.
- Listings are classified from Steam-provided fields into Free to Play, Free Promotion, Free Weekend, Demo, Playtest, or Free DLC. Paid products only qualify for temporary-free labels when Steam's release data has a zero current price and a positive original price; ambiguous/paid entries are excluded. Explicit valid promotion end timestamps are shown and expired entries are filtered. Unknown dates are omitted rather than guessed.
- Added `netlify/functions/steam-free-releases.ts`. It fetches Steam's featured new-release list, deduplicates to at most 30 app IDs, checks each app's own Steam details with bounded concurrency, and returns only valid releases no older than 30 days. The function uses a six-hour shared cache and no API key, paid proxy, or added package. The browser only requests the same-origin function URL, so Steam CORS is not needed.
- Added classification, release-window, duplicate, missing-field, request failure, empty feed, retry, and App navigation tests.

### Steam source research and limitations

- Valve's [ISteamApps documentation](https://partner.steamgames.com/doc/webapi/ISteamApps?l=english) marks the old public app list as deprecated. The replacement [IStoreService/GetAppList](https://partner.steamgames.com/doc/webapi/IStoreService) requires a Web API key and returns app IDs plus modification data, not a release-date/free-status feed. It cannot alone safely satisfy this feature.
- The [Steam Web API Terms](https://steamcommunity.com/dev/apiterms) apply to documented Web API/Steam Data usage, require keeping keys confidential, and reserve Valve's right to change or discontinue access. The store endpoints `api/featuredcategories` and `api/appdetails` used here are first-party Steam Store JSON endpoints, but Valve does not publish a stable schema, rate limit, or explicit usage contract for them. This integration is a conservative best effort; its policy basis and longevity are not guaranteed. It does not scrape Steam HTML or use a third-party proxy.
- Steam's `new_releases` featured list is limited to the entries Steam currently exposes (up to 30 here), so this is not a complete Steam release index. Steam's tested featured response did not contain review score/count fields; a read-only check of the app-reviews route returned HTML rather than JSON, so review figures are omitted rather than fabricated.
- Live checks performed directly against Steam: `featuredcategories` returned HTTP 200 JSON with 30 entries containing app IDs, names, prices, and artwork; `appdetails` returned HTTP 200 JSON with `type`, `is_free`, release date, genre, description, and artwork for a known app, and a sampled paid recent app was correctly marked `is_free: false`. The official `newreleases.xml` RSS URL returned XML, but its items were news posts with old publication dates rather than dependable app-release records, so it was not used.
- After publishing commit `f8d8b66` to `main`, native Chrome loaded the production site at `https://freeloot-gaming-deals.netlify.app/` and displayed the New Free Releases section with two live Steam listings. Both listings included artwork, release dates, descriptions, genres, visible Free to Play labels, attribution, and official Steam store links. This exercises the deployed Netlify Function from the browser and confirms that Netlify packaging, runtime invocation, outbound Steam access, response parsing, and rendering work together at the time checked.
- The deployed page reported a last check at 17:37 (local browser time). The observed result is a point-in-time check; Steam availability and the featured list can change. Direct external navigation to Steam was not separately exercised, and the six-hour cache behavior/headers were not independently inspected.

### Verification for this feature

- `npm run typecheck`: PASS (includes the Netlify function source).
- `npm test`: PASS — 7 files, 76 tests.
- `npm run build`: PASS (Vite 6.4.6 generated `dist/`; TypeScript completed first).
- `npm audit`: PASS — 0 vulnerabilities.
- The Steam function was later exercised through the published site: the production page rendered two real Steam releases through the Netlify Function, as recorded above.

### Deployment readiness

The frontend and function code are implemented, covered by local tests, and exercised through the published Netlify site with live Steam results. Steam's endpoints are undocumented and current coverage is capped at Steam's featured new-release list; those are material limitations.

## Epic Games Store giveaway coverage (2026-12-17)

### Implemented

- Added the independent `Epic Games Store` provider using a Netlify Function. The browser requests only `/.netlify/functions/epic-free-games`; GamerPower and CheapShark continue to load and fail independently.
- The function requests Epic's first-party `freeGamesPromotions` JSON endpoint for a validated two-letter country code. The browser derives that code from its locale, with US fallback. Epic's response is cached for 15 minutes (`max-age=120`, `s-maxage=900`, stale-while-revalidate 1 hour); the client refreshes Epic at a 15-minute interval and honors Retry-After on HTTP 429 responses.
- Only offers in Epic's free-games catalog with `ACTIVE` status, a real current promotion window, and `discountPercentage: 0` are eligible. Upcoming, expired, inactive, unrelated catalog items, duplicate IDs, invalid URLs, and unsafe/non-Epic artwork are excluded. Valid offers retain provider ID, title, supplied description/artwork, official product URL, start/end timestamps, region and positive original price only when the payload provides one.
- Epic listings are classified **Free Promotion**, never permanent **Free Game**. They appear in the Free Games category/shelf with the explicit Free Promotion label and in Free Promotions. Exact-title duplicate groups preserve Epic and other provider links. Existing expiration filtering and timer remove the listing when its promotion ends, even if the page remains open.
- Epic source attribution, regional label, last successful check time, loading/error/empty states, and a provider-specific retry button/countdown are shown independently from existing sources.

### Live regression check: My Time at Sandrock

- Direct requests to Epic's first-party endpoint returned HTTP 200 for both US and Poland. Both returned **My Time at Sandrock**, status `ACTIVE`, `freegames` category, `discountPercentage: 0`, and the same promotion window: **2026-12-17 16:00 UTC through 2026-12-18 16:00 UTC**.
- A local bundled invocation of the real Netlify Function against the live Poland response returned HTTP 200 with the Epic region, title, exact start/end timestamps, **Free Promotion**, and `https://store.epicgames.com/p/my-time-at-sandrock`. Epic's endpoint reported zero for both original/current price, so FREELOOT correctly omits an original price rather than inventing one. The official Epic product page independently showed the same end time and an original price of $39.99; that page price is not part of the free-promotions endpoint payload and is therefore not presented as API-supplied data.
- Epic's returned artwork URL passed an HTTP HEAD check (200). PowerShell's HEAD request to the store page returned 403, while the official page itself was verified through a web read to resolve the correct My Time at Sandrock page. No browser click-through navigation was performed.

### Provider and terms limitations

- Epic's official [Free Games page](https://store.epicgames.com/en-US/free-games) is backed by the first-party `store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions` endpoint. Epic does not publish this as a stable public API or document schema/rate limits. Epic's general Terms of Service say Epic Games Store is governed by separate store terms; the EGS EULA also does not document this endpoint's API contract. The integration uses only Epic-owned store JSON, applies low request frequency and cache controls, and has no credentials, paid service, scraping, or third-party proxy. Epic can change or restrict the endpoint without notice; continued availability is not guaranteed.
- Country selection follows the browser locale and may not always match the user's actual storefront account country. Epic is queried with that country and the interface identifies which country was checked; users should confirm regional eligibility on Epic before claiming.
- Epic's current free-games listing exposes only live promotional catalog items; it does not promise a complete record of every giveaway or historical promotion. When the source does not return a positive original price, FREELOOT omits it.

### Verification

- `npm run typecheck`: PASS.
- `npm test`: PASS — 8 files / 87 tests (includes Sandrock classification, dates, eligibility, region, URL safety, expiry removal while open, provider failure isolation, Netlify function response and Retry-After handling; existing 76 tests retained).
- Live Epic endpoint checks: HTTP 200 for US and PL; real Netlify Function local bundle HTTP 200 with Sandrock; Epic artwork HTTP HEAD 200.
- `npm run build` and `npm audit`: pending final run after implementation.
- Production deployment/browser rendering for this Epic change: pending push and Netlify publication.
