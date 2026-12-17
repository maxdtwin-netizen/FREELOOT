# FREELOOT

FREELOOT is a browser-based gaming offers discovery app built with React, TypeScript, and Vite. GamerPower and CheapShark offers are read directly in the browser. Steam release discovery and Epic Games Store giveaways use independent Netlify Functions, keeping those store requests same-origin from the browser.

## Run locally

- `npm install`
- `npm run dev` (the Netlify Function requires the Netlify CLI locally; see below)
- `npm run typecheck`
- `npm test`
- `npm run build`

## Data sources

- [GamerPower API](https://www.gamerpower.net/api-read): the app fetches live giveaways and attributes the source.
- [CheapShark API](https://apidocs.cheapshark.com/): the app fetches current PC deals and uses CheapShark's deal redirect links. CheapShark is enabled; browser-native User-Agent usage was confirmed as permitted by the user.
- [Epic Games Store Free Games](https://store.epicgames.com/en-US/free-games): the app reads Epic's first-party `freeGamesPromotions` store JSON endpoint through a Netlify Function. It includes only currently active zero-price promotion windows from the free-games catalog, classifies them as **Free Promotion**, and uses the browser locale's country (US fallback) for regional availability. Promotions are cached at the edge for 15 minutes; the page refreshes that provider every 15 minutes and removes an offer when its exact end time passes. Epic does not publish this endpoint as a stable public API or publish a request limit/schema guarantee. It is a bounded best-effort integration using official Epic store data; format or availability can change. Original prices are omitted when Epic's promotion response does not supply a positive original price.
- [Steam Store](https://store.steampowered.com/): New Free Releases are discovered from Steam's live featured `new_releases` JSON and verified against per-app Steam store details. The Netlify Function checks at most 30 candidates with five concurrent details requests and sets a six-hour shared cache. It distinguishes Free to Play, Free Promotion, Free Weekend, Demo, Playtest, and Free DLC. Steam's official Web API does not provide the required public release-discovery method: its documented public app list is deprecated, and its replacement requires a Steam Web API key but exposes modification dates rather than game release dates. The keyless Steam Store JSON endpoints used for discovery/details are not formally documented with a stable schema or published request limit, so this is a conservative best-effort integration rather than a guaranteed Steam Web API contract. New-release coverage is limited to entries in Steam's featured release list. Steam's feed does not supply user review ratings/counts, so the view does not fabricate them.
- [FreeToGame terms](https://www.freetogame.com/terms-of-use): this provider is excluded because its terms prohibit using its service to create a similar or competing website.

Provider loading, errors, empty results, rate-limit waits, and retries are handled independently. Offers come from provider responses; prices, dates, and classifications are not fabricated. Expired and explicitly unavailable offers are filtered before discovery. Provider links open in new tabs with `noopener noreferrer`.

## Personalization and scope

Wishlist, followed games, browser notification preference, and observed CheapShark price history stay in `localStorage` for the current browser and site origin. Notifications require explicit opt-in and only work while the app is open. There is no account or cross-device sync.

The app's current views are in-memory navigation from `/`; Wishlist, Followed Games, and Settings are not separate URL routes. Offer types are limited to what active providers support. The app does not claim complete coverage of hardware, subscription promotions, promo codes, or other unsupported categories.

## Netlify Function during local development

Plain Vite (`npm run dev`) does not serve Netlify Functions. To test the Steam or Epic section locally without adding a project dependency, use the Netlify CLI through `npx netlify-cli dev`. The functions run on Netlify after deployment and call only their respective first-party store hosts; no API keys or third-party proxies are used.

## Deployment

See [DEPLOYMENT.md](DEPLOYMENT.md) for the live Netlify build configuration, HTTPS/API checks, GitHub repository, and rollback steps. The public site is [freeloot-gaming-deals.netlify.app](https://freeloot-gaming-deals.netlify.app/).

## Network note

Provider requests are made directly from the browser. Provider outages, browser/network restrictions, or CORS changes can prevent results; the interface reports each source failure separately. Do not put private credentials in frontend environment variables.
