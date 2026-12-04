# Syntax & Stakes backend

Express serves the REST API and Socket.IO on the same port. SQLite stores players, sessions, seats, rounds, ready request keys, and the chip ledger. Both games use play chips.

## Run locally

Use Node.js 22.13 or later. From `backend/`:

```sh
npm ci
APP_ORIGIN=http://localhost:5173 npm run dev
```

In a second terminal, from `frontend/`:

```sh
npm install
API_TARGET=http://127.0.0.1:3001 npm run dev -- --strictPort
```

Open [http://localhost:5173](http://localhost:5173). Vite proxies both `/api` and `/socket.io`, so the browser uses one origin for HTTP, WebSocket connections, and the session cookie. If you change the Vite origin, update `APP_ORIGIN` accordingly.

To serve a built frontend from Express, run `npm run build` in both directories, then run `npm start` from `backend/` and open [http://127.0.0.1:3001](http://127.0.0.1:3001). Use `npm test` from `backend/` for the integration suite, which builds TypeScript and uses isolated databases.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3001` | HTTP and Socket.IO port |
| `HOST` | `127.0.0.1` | Listen address |
| `DB_PATH` | `backend/data/fest.sqlite` | SQLite file path |
| `DISCONNECT_GRACE_MS` | `30000` | Time to reconnect before the seat and any held stake are recovered |
| `APP_ORIGIN` | Request host | Browser origin to allow through a reverse proxy |
| `SECURE_COOKIES` | Off locally | Set to `1` for HTTPS. Also enabled by `NODE_ENV=production` |

Migrations and table seeds run automatically at startup. Supply persistently mounted storage for the SQLite file and run one backend process per database. Socket presence is tracked by that process. Seats without an authenticated socket expire after the grace period. Another authenticated tab keeps the seat alive, and a reconnect can cancel pending recovery. After a restart, previously connected seats get a new grace period and existing recovery deadlines are preserved.

## API and events

| Method | Path | Access and response |
| --- | --- | --- |
| POST | `/api/signup` | Public. Accepts `{ nickname }`, sets the HTTP-only session cookie, and returns the wallet. Signup with a valid cookie returns the existing wallet. |
| GET | `/api/me` | Session required. Returns nickname, available chips, held chips, and active table ID. |
| GET | `/api/tables` | Public. Lists tables, occupied seats, and each table's latest round. |
| GET | `/api/tables/:id` | Public. Returns one table. |
| GET | `/api/display` | Public. Returns tables, the top ten players by available plus held chips, and the latest round. |
| POST | `/api/tables/:id/join` | Session required. Send `{}`. Returns 204. |
| POST | `/api/tables/:id/leave` | Session required. Send `{}`. Returns 204. |
| POST | `/api/tables/:id/ready` | Session required. Send `{ ready: boolean }` with an `Idempotency-Key` header. Returns 204. |

API errors return `{ code, message }`. An exact retry of a successful ready request returns 204 even after settlement. Reusing its key for a different table or ready state returns 409. Use a new key for each new action.

Socket.IO publishes `table:updated` with `{ tableId }`, `round:settled` with `{ tableId, roundId }`, and `leaderboard:updated` with no payload. `wallet:updated` has no payload and goes only to sockets authenticated as the affected player. Clients fetch fresh state after connecting or receiving an update.

## Game rules

Signup grants 500 chips. Ready moves 25 chips from available to held. Unready, leaving, and expired-seat recovery return any held stake. A table settles as soon as at least two players are seated and every occupied seat is ready. After settlement, players retain their seats and return to unready.

High Card deals from a fresh deck, with ace high and suit carrying no weight. Tied winners split the pot, with extra chips going to the earliest winning seats. Dice Duel rolls two six-sided dice per player, compares totals, and returns both stakes on a tie.

## Blackjack

The Green Room seats up to four players at 50 chips per initial hand. The even stake keeps the 3:2 natural-blackjack payout exact in whole chips. Each seat can split once, and matching ranks qualify for a split. Split aces take one extra card each. A two-card 21 after a split pays as an ordinary win. Double is available on the first two cards of a playable hand when the wallet can cover the extra stake. The dealer stands on hard and soft 17.

Use the existing join and ready endpoints to place the fixed stake. Fetch `GET /api/tables/blackjack/blackjack` for the current state and send `{ roundId, version, action }` to the same path with POST for hit, stand, double, or split. The values come from the snapshot's `id` and `version`.

Emit `blackjack:subscribe` with the table ID on connect or reconnect for a full `table_state`. Updates arrive as `table_state`, `card_dealt`, `turn_started`, or `round_result`, each with a complete snapshot and increasing `seq`. Subscribe again to resync. Spectators receive public cards and results. The authenticated active player also receives their legal actions. The server spaces deals and dealer reveals about 600 ms apart and auto-stands after 15 seconds without a decision.

## European roulette

The server keeps running one roulette table. The betting window lasts 20 seconds, followed by a 2-second lock, a 6.3-second wheel animation, and a 5-second result. The server chooses one winning pocket from 0 through 36 with `crypto.randomInt`. Stakes and payouts use the shared play-chip wallet.

- `GET /api/roulette` returns the current table snapshot and the last ten completed numbers. An authenticated caller also gets their own `my_bets` for that round.
- `POST /api/roulette/bets` takes `{ round_id, bet, wager }` and an `Idempotency-Key` header. Use the current snapshot's round ID. A bet immediately holds the stake, and an identical retry returns the original receipt. Wagers are positive whole chips.
- Inside selections use `{ type: "straight" | "split" | "street" | "corner", numbers: [...] }`. Dozen and column use `{ type: "dozen" | "column", index: 1 | 2 | 3 }`. Even-money selections use `{ type: "red" | "black" | "odd" | "even" | "low" | "high" }`. Low means 1–18 and high means 19–36. Zero loses all outside bets.
- Emit `roulette:subscribe` on connect, reconnect, or resync for a public `table_state`. The stream uses `seq`, `round_id`, and server timestamps. It sends `spin_started` about 250 ms before `spin_started_at_ms`, with `winning_number` and `spin_duration_ms`. Animate using the server time estimate and catch up by elapsed time if the event arrives late. A snapshot during a spin provides the same target and timeline.
- `spin_result` is published after all bets and wallets commit in one transaction. Each affected player receives a private `balance_update` with available and held chips. The requester's settled bets report gross `payout`, including the returned stake on wins. The same private wallet event also acknowledges a new chip hold.
