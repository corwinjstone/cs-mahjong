# Mahjong at the Jade Table

| Folder | What it is | Where it appears |
| --- | --- | --- |
| `mahjong-site/` | The website | `www.yourdomain.com` |
| `mahjong-game/` | The game | `www.yourdomain.com/mahjong` |
| `mahjong-dashboard/` | Jade Table Studio, the dashboard for the designer and developer (installable as an app) | `www.yourdomain.com/admin` |

Every merge to `main` publishes both together. Until there's a domain they are at https://corwinjstone.github.io/cs-mahjong/ and https://corwinjstone.github.io/cs-mahjong/mahjong/.

## First-time setup
The repository has to be public for free GitHub Pages.

Once the first publish has run, open **Settings → Pages**: under Branch choose `gh-pages` and `/ (root)`, then Save.

## Connecting the domain
1. In GitHub, your profile **Settings → Pages → Add a domain** to verify you own it. This stops anyone else from claiming it.
2. At the company you bought the domain from, add these DNS records:

   | Type | Name | Value |
   | --- | --- | --- |
   | CNAME | `www` | `corwinjstone.github.io` |
   | A | `@` | `185.199.108.153` |
   | A | `@` | `185.199.109.153` |
   | A | `@` | `185.199.110.153` |
   | A | `@` | `185.199.111.153` |

3. Put the address, such as `www.yourdomain.com`, in the `DOMAIN` file and merge.
4. In Firebase (`cs-mahjong`), **Authentication → Settings → Authorized domains**, add the domain with and without `www`.
5. In this repository, **Settings → Pages**, tick **Enforce HTTPS** once it's offered. It can take up to a day.

## Trying it on a computer
`bash build.sh && python3 -m http.server 8000 --directory dist`, then open http://localhost:8000.

## Jade Table Studio (the dashboard)
Open `/admin/` and sign in with Google. The game sends anonymous play statistics (`mahjong-game/stats.js`): visits, devices, games, hands, load time, frame rate, errors and install-banner use. No names or table codes.

One-time setup in Firebase (`cs-mahjong`):
1. **Authentication → Sign-in method**: turn on **Google**.
2. Sign in at `/admin/`. It shows the exact Firestore rules for your account, with a Copy button. Paste them into **Firestore → Rules** next to the existing table rules, and Publish.

Until then the game's statistics are refused quietly and nothing changes for players. **Preview with sample data** shows the dashboard with made-up numbers.
