# Mahjong at the Jade Table

| Folder | What it is | Where it appears |
| --- | --- | --- |
| `mahjong-site/` | The website | `www.yourdomain.com` |
| `mahjong-game/` | The game | `www.yourdomain.com/mahjong` |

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
