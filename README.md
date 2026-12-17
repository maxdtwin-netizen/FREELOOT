# FREELOOT

FREELOOT is a browser-based gaming offers discovery app built with React, TypeScript, and Vite. It reads current offers directly from GamerPower and CheapShark; no API keys, backend, or proxy are used.

## Run locally

- `npm install`
- `npm run dev`
- `npm run typecheck`
- `npm test`
- `npm run build`

## Data sources

- [GamerPower API](https://www.gamerpower.net/api-read): the app fetches live giveaways and attributes the source.
- [CheapShark API](https://apidocs.cheapshark.com/): the app fetches current PC deals and uses CheapShark's deal redirect links. CheapShark is enabled; browser-native User-Agent usage was confirmed as permitted by the user.
- [FreeToGame terms](https://www.freetogame.com/terms-of-use): this provider is excluded because its terms prohibit using its service to create a similar or competing website.

Provider loading, errors, empty results, rate-limit waits, and retries are handled independently. Offers come from provider responses; prices, dates, and classifications are not fabricated. Expired and explicitly unavailable offers are filtered before discovery. Provider links open in new tabs with `noopener noreferrer`.

## Personalization and scope

Wishlist, followed games, browser notification preference, and observed CheapShark price history stay in `localStorage` for the current browser and site origin. Notifications require explicit opt-in and only work while the app is open. There is no account or cross-device sync.

The app's current views are in-memory navigation from `/`; Wishlist, Followed Games, and Settings are not separate URL routes. Offer types are limited to what active providers support. The app does not claim complete coverage of hardware, subscription promotions, promo codes, or other unsupported categories.

## Deployment

See [DEPLOYMENT.md](DEPLOYMENT.md) for the prepared Netlify build configuration, HTTPS/API checks, GitHub setup status, and steps to publish. The site has not been published.

## Network note

Provider requests are made directly from the browser. Provider outages, browser/network restrictions, or CORS changes can prevent results; the interface reports each source failure separately. Do not put private credentials in frontend environment variables.
