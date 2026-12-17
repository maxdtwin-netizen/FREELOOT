# FREELOOT public beta deployment

This project is a Vite static single-page app. Netlify settings are in the root `netlify.toml`; no server functions, API keys, backend, or proxy are used.

## Current readiness and Git status

- The production build writes to `dist/` and the Netlify build command is `npm run build`.
- GamerPower and CheapShark requests run directly from the browser over HTTPS. Both provider URLs and offers remain enabled.
- The application has one document route, `/`. Navigation between Discover, Wishlist, Followed Games, and Settings is in-memory React state; those views are not separate URL routes and cannot currently be opened as `/wishlist`, `/followed`, or `/settings` directly. Netlify's SPA rewrite serves the app shell for requested paths, but does not add URL routing to the React app.
- Wishlist, followed games, settings, and observed price history use browser `localStorage`. They persist on the same origin in the same browser profile. A new Netlify preview hostname or a changed custom domain is a different origin and will have separate local data.
- Git is initialized on `main`, with the deployment-ready project committed locally on `main`. No remote is configured and the project has not been pushed. The working tree is clean.
- GitHub publishing is currently blocked because no cached GitHub credential is available in this environment (`gh` is also not installed). Netlify is not connected and its CLI is unavailable. No repository or site has been created.

## Connect GitHub and Netlify

After signing into GitHub from an authorized environment, check whether the public `FREELOOT` repository already exists under the intended account. If it exists and is not clearly this project, do not overwrite it. If it does not exist, create an empty public repository without a README or license. The local project is already committed on `main`; add the new remote and push without force:

```powershell
git remote add origin https://github.com/<OWNER>/FREELOOT.git
git push -u origin main
```

Check `git status --short` after pushing; `.gitignore` excludes dependencies, build output, TypeScript build metadata, Netlify's local folder, and `.env` files. Never commit credentials.

In Netlify, choose **Add new project / Import an existing project**, connect GitHub, and select the FREELOOT repository. Keep the repository root as the base directory. Netlify reads the root `netlify.toml`, which sets:

| Setting | Value |
| --- | --- |
| Build command | `npm run build` |
| Publish directory | `dist` |
| Node.js build version | `22` |

The project has no environment variables to configure. Import the pushed repository into a Netlify site using the Free plan; do not enter payment details or enable paid add-ons. The authorized publication attempt could not reach this step because no Netlify account connection was available.

Choose only Netlify's **Free** plan and use the provided `*.netlify.app` address; a custom domain is optional and may cost money. Current Netlify documentation lists 300 monthly credits with a hard limit and no auto-recharge for Free, and says Free users are not charged; a site can pause when limits are reached. Do not upgrade, buy credit packs, or enable paid add-ons. The public documentation reviewed here does not establish whether the signup flow for your specific account will request a payment card; if it does, stop before entering payment details and ask before proceeding.

With continuous deployment enabled, new commits pushed to the production branch trigger a production build and deploy. Pull requests/other branches can use Deploy Previews if enabled in the Netlify project. A failed build does not replace the published deploy. Confirm the production branch and deploy behavior in Netlify before making the first public deploy.

## HTTPS, APIs, and browser data

Netlify provides HTTPS certificates for its hosted domains. After the site exists, confirm HTTPS is active and enable **Force HTTPS** in domain settings before sharing the public URL. Current provider endpoints are HTTPS. A real request check with an HTTPS `Origin` returned HTTP 200, JSON content, and `Access-Control-Allow-Origin: *` from both GamerPower and CheapShark. CheapShark's successful host-network check used a descriptive User-Agent; in the deployed browser the platform supplies its native User-Agent, which the user has confirmed is permitted.

Personal data has no backend sync or export. It remains in that browser's local storage on the exact deployed origin; it is not shared with a Netlify preview or a different domain. Browser notifications require the visitor's explicit opt-in and only work while FREELOOT is open.

## Public-site test checklist

After the production URL has been approved and deployed:

1. Open the root site over HTTPS and reload it; confirm the page and offer cards render.
2. Confirm both provider status panels load independently, and inspect live offers, safe source links, artwork, filtering, sorting, and retry states.
3. Use a real offer card to add a game to Wishlist and Followed Games. Reload the same production URL and confirm those entries remain. Remove a game and confirm it disappears.
4. Open Settings, check that notification permission is requested only after selecting Enable, then disable it. Check price history only after FREELOOT has observed a second qualifying CheapShark price for the same game/store/currency.
5. Test the confirmation flow before clearing local data. Confirm the browser records no credentials or provider secrets.
6. Open `/` directly in a fresh tab. The app has no separate deep-link routes at this time; `/wishlist`, `/followed`, and `/settings` are not direct views.
7. Check the browser console and Network panel for CSP violations, API/CORS failures, failed assets, or JavaScript errors.

## Roll back

In Netlify, open the site's **Deploys** list, open the last known-good successful deploy, and select **Publish deploy**. This republishes that prior static deploy; it does not change Git history. With automatic production publishing on, a later production-branch push can replace the rollback, so fix or pause the source deploy before pushing again.

## Netlify references

- [Build settings and `netlify.toml`](https://docs.netlify.com/build/configure-builds/overview/)
- [Automatic build/deploy behavior](https://docs.netlify.com/build/configure-builds/stop-or-activate-builds/)
- [Single-page app redirects](https://docs.netlify.com/build/configure-builds/javascript-spas/)
- [Custom response headers](https://docs.netlify.com/manage/routing/headers/)
- [HTTPS and SSL](https://docs.netlify.com/manage/domains/secure-domains-with-https/https-ssl/)
- [Manage deploys and publish a previous deploy](https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview/)
- [Current credit-based plans](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/credit-based-pricing-plans/)
