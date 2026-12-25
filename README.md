# ♜ TheRook

**Play now: https://therookchess.github.io/**

TheRook is a free chess game to play with friends, right in the browser. No sign-up, no ads.

## Play with a friend
1. Open the site and type your name.
2. Press **Invite link** and send it to your friend.
3. They open it, you press ✓ to accept, then press **Play**.

Both of you need the page open at the same time.

## Features
- Friends list with online status and your win / loss / draw record
- Clocks, chat, draw offers, takebacks, resign, rematch
- 17 bots rated from about 100 Elo up to full-strength Stockfish, and two-players-one-screen
- Move history with replay, copy PGN, four board colours, sounds
- Works on phones; an unfinished game survives a page refresh

## How it works
A static site: no server of its own. [PeerJS](https://peerjs.com)'s free service introduces
two browsers, which then talk directly over WebRTC. Chess rules come from
[chess.js](https://github.com/jhlywa/chess.js). The bots are [Stockfish](https://stockfishchess.org) (GPL-3.0),
running in your browser through [Stockfish.js](https://github.com/nmrugg/stockfish.js), loaded from unpkg.

- Your name, friend code and friends are saved in your browser only. Clearing site data resets them.
- Some strict school or work networks block direct connections.
- Each player's browser checks the other's moves, but clocks are trusted. It is made for friends, not tournaments.
- Your friend can see your IP address, as with any direct connection.

## Run locally
Serve the folder with any static web server and open it. Add `?p=2` in a second tab to test as a second player.
