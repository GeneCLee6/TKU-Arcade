# TKU Arcade

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/lockup-dark.svg" />
  <img src="docs/brand/lockup-light.svg" alt="TKU Arcade · 淡江遊樂場" height="64" />
</picture>

A browser game lobby with 16 multiplayer board and party games and a real-time 3D kart racer, running entirely on Cloudflare Workers and Durable Objects.

**Live demo:** https://tku-arcade.genelee-pro.workers.dev (no sign-up: pick a nickname, or press "Play the computer" to start a game on your own)

![The TKU Arcade lobby](docs/screenshots/lobby.jpg)

Built for a university bridge club's circle of friends (TKU is Tamkang University): open one link, pick a nickname, choose a game and play together on phones or laptops, with no game servers to manage. Non-commercial and friends only.

| | |
| --- | --- |
| Games | 16 turn-based board and party games, 1 real-time 3D kart racer |
| Kart content | 14 original tracks (each also raceable in reverse), 21 vehicles (including 3 hover bikes), 14 items, 4 computer levels |
| Kart netcode under load | 6 players, 3-lap item race on a preview deployment: 17,482 frames judged by the server, 0 dropped; relay latency p50 / p95 / p99 = 35 / 47 / 70 ms; about 0.8 kB/s up and 4 kB/s down per player |
| Tests | 5,600+ Vitest unit and integration tests, 64 Playwright end-to-end specs, an automated playthrough of every board game, visual regression |
| Languages | English and Traditional Chinese, picked from the browser and switchable at any time |

## Features

**Lobby and rooms**
- Nickname entry or optional club sign-in, a public room list, four-digit room codes, QR invites and optional room passwords.
- Seats, ready checks, host controls (kick, hand over, end game), chat, emoji reactions and rematch.
- Reconnection puts a player back in the same seat of the same game; the host can skip, or play for, someone who has left.
- "Play the computer": eleven of the board games have server-side computer players at two levels, so one person can open a full table. They see only what a person in their seat would.
- Replays of finished games, rebuilt from the RNG seed and the action log.

**Board and party games (16):** Promotion (the traditional Chinese dice-and-board game, in a simple and a full edition), Texas Hold'em, Silent Table, Spectrum, Bluff Reader, Odd Word Out, Lantern Lane, Clubroom Tiles, Kite Day, Tamsui Traders, Secret Scroll, Wasabi Dumplings, Palace Bluff, Misery Line, Word Bridge and Clue Clash. Several names are working titles; every game has a rules page in both languages.

**3D kart racer**
- Race rooms for up to eight players: item races and pure races, solo or red-versus-blue team races, and computer opponents up to an expert level that drives racing lines and shortcuts.
- Arcade drift-and-boost handling tuned through play tests, solo time trials with ghosts, and a grand prix over several cups.
- A track editor with branching routes, shareable track codes and server-side validation.
- Spectating, race replays, touch controls, gamepads and graphics tiers that step down automatically when the device cannot keep up.
- An original soundtrack and ambience synthesised live with WebAudio (no audio files), night lighting and animated drivers.

## Tech stack

- **Frontend:** React 19, TypeScript (strict), styled-components, Vite, three.js (kart only)
- **Backend:** Cloudflare Workers, Durable Objects (hibernating WebSockets), D1 (SQLite), R2
- **Testing:** Vitest, Testing Library, Playwright with axe accessibility checks, oxlint
- **CI/CD:** GitHub Actions with a preview deployment per pull request; merging to `main` deploys to production

## Architecture

```mermaid
flowchart LR
  Browser["Browser<br/>React UI + three.js kart"] -- "HTTPS: static assets, REST" --> Worker["Cloudflare Worker"]
  Browser <-- "WebSocket: JSON actions, binary kart frames" --> Room["RoomDO<br/>one Durable Object per room"]
  Worker --> Room
  Worker --> Lobby["Lobby DO<br/>public room list"]
  Worker --> Limiter["Rate-limiter DOs"]
  Room --> D1[("D1: accounts, results,<br/>flags, metrics")]
  Worker -- "nightly backup" --> R2[("R2")]
```

- **Client:** a fixed-step simulation loop for the kart runs outside React. Every UI string goes through `t()`, and CI fails on a missing translation. A game's rules, options and strings load only with its room, and a bundle budget in CI keeps the first load small.
- **Server:** one Cloudflare Worker serves the static assets and the API; Durable Objects hold the rooms, the lobby and a sharded rate limiter. A nightly cron exports D1 to R2.
- **Game framework:** each board game is a pure `GameModule` (`init / reduce / view / legalActions / isOver / result`, with optional timers and a computer-player policy). The `RoomDO` is the only place where game state changes: it checks every action, cuts hidden information per seat in `view`, and pushes JSON patches to clients. A replay is the seed plus the action log, run through the same code.

Full design: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md); kart networking: [`docs/KART-NETCODE.md`](docs/KART-NETCODE.md).

## Engineering highlights

- **An authoritative room without a physics server.** Each client simulates its own kart and streams compact binary frames; the `RoomDO` relays them and judges checkpoints, laps, finishing order and every item pickup and hit. Frames faster than that vehicle's speed cap, off the map, ahead of the room clock or out of order are refused (`judgeFrame` in `shared/kart/race.ts`), so a modified client cannot award itself a lap or a hit. A 6-player load test on real Cloudflare relayed 17,482 frames with none dropped and a p95 relay latency of 47 ms.
- **Hidden information that stays hidden, checked by randomised tests.** A shared harness plays every game with random legal actions from a seed and, at every step, checks that no hidden card, role or word appears in the view of anyone who should not see it, and that replaying the log reproduces the game. A failure names the seed and step, so it can be replayed exactly.
- **Exactly-once actions across reconnects.** Every client message carries a per-page session id and an increasing sequence number; the room acknowledges what it has handled and ignores repeats. A phone that drops its connection and resends never plays the same card twice.
- **One pure rules engine everywhere.** The same `GameModule` code runs in the Durable Object, the replay viewer, the server-side computer players and a terminal playthrough script (`npm run play -- <game>`), so the rules have a single source of truth.
- **Smooth on modest hardware.** Frame-time instrumentation (p50 / p95 / p99, long frames and their causes) drove shader pre-warming before the start, fewer draw calls and allocations, automatic graphics step-down and a steady 30 fps mode when the processor cannot keep up.

## Testing and CI

- **Vitest** covers the rules engines, the room server (run without Cloudflare on a fake clock), the protocol, the kart physics and the React screens.
- **Playwright** runs end-to-end tests through the real Worker and Durable Objects; a **sweep** plays every board game from the waiting room to the result on desktop and phone sizes with accessibility (axe) and layout checks; **visual regression** compares screenshots.
- **CI** on every pull request: lint, strict type check, i18n parity, asset registry, bundle budget, unit tests, the visual and sweep jobs, and a preview deployment per PR.

## Security

- A strict Content-Security-Policy and security headers on every response.
- Rate limits shared across every instance (room creation, WebSocket upgrades, owner endpoints), per-address connection caps, and salted, hashed room passwords with a lockout after repeated failures; addresses are hashed and never stored.
- Owner-only endpoints for per-game feature flags, metrics and a cost dashboard that warns at 80% of the free tier. Detail in [`docs/SECURITY.md`](docs/SECURITY.md).

## Getting started

Requires Node.js 22 or later.

```bash
npm ci
npm run dev            # http://localhost:5175
npm run lint && npm run typecheck && npm run check-i18n && npm test && npm run build
npm run test:browser   # Playwright end-to-end
npm run test:sweep     # every board game played to its end, three screen sizes
npm run play -- <game> # a random playthrough in the terminal
```

The games run locally without any secrets. Optional Worker secrets (set with `wrangler secret put` in production, or in an untracked `.dev.vars` locally) switch on extra features: `AUTH_SHARED_SECRET` and `ARCADE_LOGIN_SECRET` (club sign-in), `STATS_KEY` (owner dashboard), `CF_ANALYTICS_TOKEN` and `CF_ACCOUNT_ID` (cost dashboard), `ALERT_WEBHOOK_URL` and `LONGTALK_URL`. Deployment steps are in [`DEPLOY.md`](DEPLOY.md).

## Project status

Live and in use. All 16 board games and the kart racer (solo and online) are released. Since late November 2026 the project has been in a smoothness-first phase with new features frozen: current work is frame-time and tap-latency tuning, measured so far on desktop Chromium with CPU throttling; real-phone measurements are still to come. Current status: [`docs/NEXT.md`](docs/NEXT.md); batch order: [`docs/ROADMAP.md`](docs/ROADMAP.md).

Planning and design documents in docs/ are written in Chinese, the working language of the project. Code, comments, commits and this README are in English.

Built spec-first with AI coding agents (Claude Code); every change goes through review, tests and CI.

## Intellectual property

Game mechanics can be learned from; their expression is not copied. Every name, character, track, piece of art, piece of music and prompt deck here is original, or CC0 / CC BY and registered in `docs/ASSETS.md`. A game inspired by a modern design names it only once, descriptively, on its own rules page. The reasoning is in [`docs/PRD/01-legal-ip-analysis.md`](docs/PRD/01-legal-ip-analysis.md).

## Related projects

Same stack and planning method as [TKU BridgeTable](https://github.com/GeneCLee6/TKU-BridgeTable) (an online bridge table on Durable Objects), [TKU BridgeHall](https://github.com/GeneCLee6/TKU-BridgeHall) and [LongTalk](https://github.com/GeneCLee6/LongTalk).

## Licence

The source is public for review only. No open-source licence has been chosen, so all rights are reserved: you may read the code, but not copy, modify or redistribute it. Game names, artwork, characters, tracks, audio and prompt decks are original works of the project and are not licensed for reuse.
