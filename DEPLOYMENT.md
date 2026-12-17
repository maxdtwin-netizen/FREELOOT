# FREELOOT deployment

## Published production site

- Site: [https://freeloot-gaming-deals.netlify.app/](https://freeloot-gaming-deals.netlify.app/)
- Public source: [maxdtwin-netizen/FREELOOT](https://github.com/maxdtwin-netizen/FREELOOT), branch `main`.
- Netlify site: `freeloot-gaming-deals`, connected to GitHub with automatic publishing enabled.
- The site uses the Netlify Free plan. The account billing page confirmed no payment details are required and no card is saved. Do not enable paid add-ons or enter payment details.

## Build configuration

The repository root `netlify.toml` configures the Vite site and a single Netlify Function:

| Setting | Value |
| --- | --- |
| Build command | `npm run build` |
| Publish directory | `dist` |
| Node.js build version | `22` |
| Function directory | `netlify/functions` |

It also configures the SPA app-shell rewrite and response security headers. The Steam release function calls Steam Store endpoints from Netlify; the browser calls only the same-origin function URL. No API key, environment variable, paid proxy, or extra dependency is used. Both GamerPower and CheapShark remain enabled and are requested directly by the browser over HTTPS. CheapShark's browser-native User-Agent usage was confirmed permitted by the user.

Netlify's current Free plan includes a monthly hard-capped credit allowance; the function is edge-cached for six hours and checks at most 30 Steam release entries per cache refresh. No paid add-ons or auto-recharge are configured. Steam Store endpoint request limits are unpublished, so the function is deliberately bounded, but Steam-side restrictions may still change.

## Updating the site

Commit changes on `main` and push them to GitHub. Netlify automatically builds and publishes commits from that branch. Before pushing, run the project's checks and inspect `git status` to ensure no credentials or local environment files are included. `.gitignore` excludes environment files and generated output; never commit secrets.

```powershell
npm run typecheck
npm test
npm run build
npm audit
git status --short
git push origin main
```

Open the site's **Deploys** page in Netlify to follow the build. A failed build does not replace the last successful production deployment.

## Production checks and limitations

The deployed HTTPS root loaded in native Chrome. After commit `f8d8b66` was pushed to `main`, Chrome displayed the New Free Releases section with two live Steam listings returned through the deployed Netlify Function. The listings showed Steam artwork, dates, descriptions, genres, Free to Play labels, attribution, and official store links. GamerPower and CheapShark independently showed 92 and 30 live offers at that check. Search and platform filtering/reset were exercised on the deployed site. Direct navigation to Steam links, notification behavior, response security headers, and the six-hour cache headers were not separately verified.

The app currently has one document route, `/`. Discover, Wishlist, Followed Games, and Settings are in-app views and do not have direct deep-link URLs. Personal data is stored in browser `localStorage` for the exact site origin and browser profile; it does not sync across devices or preview/custom-domain origins. Browser notifications require explicit opt-in and work only while FREELOOT is open.

Steam's documented public app list is deprecated, and its recommended replacement is not an unrestricted public release feed. The feature therefore relies on Steam-owned but undocumented Store JSON endpoints for the featured new-release list and individual app details. Steam has not published a stable schema or usage limit for these endpoints. The RSS feed was also checked but yielded news posts, not usable app release records. Current featured-list coverage is limited, and review scores/counts are omitted because the tested release payload does not provide them. The Netlify Function has now been exercised by the published site and returned live results, but Steam-side restrictions, schema stability, and cache headers remain limitations.

## Rollback

In Netlify, open the site's **Deploys** list, select a previous successful deploy, and choose **Publish deploy**. This republishes that static build without changing Git history. With automatic publishing enabled, a later push to `main` can replace the rollback; correct the source change before pushing again.
