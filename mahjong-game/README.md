# Mahjong at the Jade Table

A 3D multiplayer Mahjong game for two to four players, each on their own phone or computer. Classic rules, ivory-and-jade tiles with raised relief, three photoreal rooms (café, kitchen, backyard pool), and practice games against bots.

Live version (Claude artifact): https://claude.ai/artifact/7GnL5oD3MgYifSUMsWGyYK

## Files

| File | What it does |
| --- | --- |
| `index.html` | Page layout, all styles, the start screen, lobby, scoreboard, menus and panels |
| `main.js` | Game flow: tables, seats, turns, calls, scoring screens, invites, call history, camera and voice |
| `game.js` | Classic Mahjong rules engine (deal, draws, discards, Pung/Kong/Chow, winning hands, scoring) |
| `scene.js` | The 3D table in three.js: tiles with real relief, rooms, camera moves, touch and mouse controls |
| `tiles.js` | Loads the tile face artwork |
| `american.js` | American Mahjong: 152 tiles with jokers, the Charleston, the Jade Table card of hands, exposures, joker swaps, scoring and bots. `game.js` hands every table whose `variant` is `american` to it |
| `stats.js` | Anonymous play statistics for the studio dashboard (website only) |
| `net-firebase.js` | Online tables on Firebase for the website version (anonymous sign-in, Firestore) |
| `firebase-config.js` | The Firebase project's public web keys |
| `faces/` | 42 tile faces: colour (`NN.jpg`), height map (`NN_h.png`) and normal map (`NN_n.jpg`) |
| `rooms/` | Room backdrops, table woods and the jade texture for tile backs |
| `brand/` | Logo, wordmark, start-screen artwork and the animated logo layers |
| `mat.jpg` | The peacock table mat |

## Running it

The page loads three.js r128 from cdnjs and has no build step: serve the folder with any static server, for example

```
cd mahjong-game
python3 -m http.server 8000
```

then open http://localhost:8000.

Practice games against bots work anywhere.

Online tables work in two places: inside Claude (the artifact, using Claude's `db` and `user` capabilities) and on the website (GitHub Pages), using Firebase with anonymous sign-in and Firestore. On the website, invitations carry a link with `?table=CODE` that opens straight to the table. Camera and voice are switched off for now.

## Versions
Players choose **Classic** or **American** on the start screen, in the lobby (host) or in the menu (a change during a game starts with the next deal). The table keeps it in `variant` (`nextVariant` for a change waiting for the next deal).

American hands come from `CARD` in `american.js`: the Jade Table Practice Card (2027 Edition), 36 original hands kept in Corwin's sheet "Jade Table - American Mahjong Practice Card Configs" (the official league card is copyrighted and changes every year). Each line keeps the sheet's `id` (Hand_ID), `hint` and bot weight `w`; `nj: true` marks a hand that takes no jokers; a row that allows "1 or 2 suits" is two lines with the same id. Each hand is written in tiles, e.g. `FF 2027/a 2222/b 7777/c`; the notation is explained at the top of the list. Edit or add hands there; every hand must have 14 tiles.

The joker's face is `faces/42.jpg` (with `42_h.png` and `42_n.jpg` for its relief). Replace them with your own design whenever you like.
