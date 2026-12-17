# FREELOOT deployment

## Published production site

- Site: [https://freeloot-gaming-deals.netlify.app/](https://freeloot-gaming-deals.netlify.app/)
- Public source: [maxdtwin-netizen/FREELOOT](https://github.com/maxdtwin-netizen/FREELOOT), branch `main`.
- Netlify site: `freeloot-gaming-deals`, connected to GitHub with automatic publishing enabled.
- The site uses the Netlify Free plan. The account billing page confirmed no payment details are required and no card is saved. Do not enable paid add-ons or enter payment details.

## Build configuration

The repository root `netlify.toml` configures the static Vite deployment:

| Setting | Value |
| --- | --- |
| Build command | `npm run build` |
| Publish directory | `dist` |
| Node.js build version | `22` |

It also configures the SPA app-shell rewrite and response security headers. No backend, server functions, API keys, environment variables, or proxy are used. Both GamerPower and CheapShark remain enabled and are requested directly by the browser over HTTPS. CheapShark's browser-native User-Agent usage was confirmed permitted by the user.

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

The deployed HTTPS root returned HTTP 200 and loaded in Chrome. At verification time, GamerPower and CheapShark independently returned live offers (92 and 30 respectively). Search and platform filtering/reset were exercised on the deployed site. Wishlist, notifications, deployed response headers, and navigation to external offer destinations were not separately verified.

The app currently has one document route, `/`. Discover, Wishlist, Followed Games, and Settings are in-app views and do not have direct deep-link URLs. Personal data is stored in browser `localStorage` for the exact site origin and browser profile; it does not sync across devices or preview/custom-domain origins. Browser notifications require explicit opt-in and work only while FREELOOT is open.

## Rollback

In Netlify, open the site's **Deploys** list, select a previous successful deploy, and choose **Publish deploy**. This republishes that static build without changing Git history. With automatic publishing enabled, a later push to `main` can replace the rollback; correct the source change before pushing again.
