# Mahjong at the Jade Table

| Folder | What it is | Where it appears |
| --- | --- | --- |
| `mahjong-site/` | The website | `www.yourdomain.com` |
| `mahjong-game/` | The game | `www.yourdomain.com/mahjong` |
| `mahjong-dashboard/` | Jade Table Studio: play statistics, customers and staff (installable as an app) | `www.yourdomain.com/admin` |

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
Open `/admin/` and sign in with Google. The game sends anonymous play statistics (`mahjong-game/stats.js`): visits, devices, games, hands, load time, frame rate, errors and install-banner use. No names or table codes. Names show only under **Live now**: a small note per open game carries them, and it's deleted when the player leaves (an admin opening the dashboard also clears notes older than an hour).

Scorecards, chart bars, table rows and live tables can be pressed (`mahjong-dashboard/drill.js`): they open the records behind them, a record opens its whole visit, and an error opens what it probably means, its line of code on GitHub and **Send to Claude**. **Mark as fixed** is remembered in that browser only.

One-time setup in Firebase (`cs-mahjong`):
1. **Authentication → Sign-in method**: turn on **Google**.
2. Sign in at `/admin/`. It shows the exact Firestore rules for your account, with a Copy button. Paste them into **Firestore → Rules** next to the existing table rules, and Publish.

Until then the game's statistics are refused quietly and nothing changes for players. To try the dashboard with made-up numbers, run the built site on your own computer and open `/admin/?demo`; the live site has no sample data.

### Customers and staff
**Customers** shows each subscriber's name, email, game names, plan, card brand and last four digits, payment history with receipts, devices, recent errors, notes and every staff action. **Staff** (admins only) adds people by Google email as an Admin or an Agent.

| | Agent | Admin |
| --- | --- | --- |
| View and search customers, payments, game names | ✓ | ✓ |
| Notes, fix name or email, block or unblock online play | ✓ | ✓ |
| Give a free month, cancel a subscription | ✓ | ✓ |
| Refund a payment | | ✓ |
| Add or remove staff, see the full staff log | | ✓ |

Card numbers are never stored: Stripe keeps the card. Customer records hold only what's listed above plus Stripe's customer reference. Plans, cards and payments are written only by the billing server (to come with Stripe), so staff can't change them by hand. Until then, free months, cancellations and refunds stay switched off on real data; refunds, cancellations and free months work with the made-up data of `/admin/?demo` on your own computer.

### Inbox
Messages from the website's **Contact us** page (`contact.html`: name, email, phone if given, subject and a message of up to 2,000 characters) arrive under **Inbox** in the dashboard, laid out like a mail app: folders and search on top, the list on the left and the message on the right. The inbox is shared, so read, starred, archived and trashed are the same for everyone; only admins can delete a message for good. New messages appear by themselves while the Studio is open, with a count on the tab and, if allowed, a browser notification. **Reply** and **Forward** keep a copy, then open Gmail as mahjong.at.jadetable@gmail.com with everything filled in.

The confirmation a customer gets by email, and the copy sent to the Jade Table mailbox, come from `mahjong-mail/mail.gs`, a Google Apps Script that runs inside that Gmail account (setup steps are at the top of the file). Its web app URL goes in `MAIL` in `mahjong-site/contact.html`; while that's empty, no email is sent and the form doesn't promise one.

 Firebase needs the updated rules once: until they're published the form can't send, and the Inbox page shows the rules with a Copy button.

### Feedback
Players send a name, email and a comment of up to 200 characters from **Feedback** in the game's menu, with up to three screenshots or short videos (`attach.js`: pictures are shrunk, videos can be up to 15 MB, and both are stored in Firestore in pieces, so no paid storage is needed; the free plan holds 1 GB in all, so delete old ones). The notes appear under **Feedback** in the dashboard, where staff add notes, forward one to a teammate, send it to Claude to fix, or close it with what was done; admins can also delete one. Every action is kept in that feedback's History. They are kept apart from the anonymous play statistics. Firebase needs the updated rules once: the Feedback page shows them with a Copy button until they're published.

**Send to Claude** opens Claude Code (claude.ai/code) with this repository and the request filled in; whoever presses it needs a Claude account with GitHub connected. Nothing runs until they press send there, and Claude opens a pull request rather than publishing. The player's name and email are left out. **Forward** saves the forward and opens an email to send from your own mail app.

The Firestore rules for all of this are shown at `/admin/` after signing in. A blocked account keeps practice games but can't open or join online tables.

## Website navigation

The bar at the top of every website page is styled by `mahjong-site/nav.css` and run by `nav.js`, which shrinks the page's big logo (marked `data-biglogo`) into it on scroll. Its links are in each page's HTML, so change them in all four pages together.

## Copyright

© 2026–2027 Ondeck Ventures, LLC. All rights reserved. See `LICENSE`. The same line is in the game (home screen and menu) and on the website (every footer and `terms.html`), so update the years in all of them together.

## New-level celebration

When a finished game takes a player to a new level, the score card shows first, then that level's figure makes its entrance over it, and the score card comes back. The entrances live in `mahjong-site/levels.js`; `build.sh` copies the file beside the game, so both use the same ones. To look at any level without playing up to it, open the game with `?celebrate=7` (2 to 10).
