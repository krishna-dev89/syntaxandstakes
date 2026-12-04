# Syntax & Stakes frontend

Run `npm ci` and `npm run dev` in this directory. Open the printed URL for signup, or visit `/display` for the projector. Use separate browser profiles or private windows to sign up as different players. The default development fixture service keeps sessions, chips, and rounds in server memory and resets them on restart.

For live backend development, put `API_TARGET=http://127.0.0.1:3001` in `.env.local` and restart Vite. That turns off the fixtures and proxies REST and Socket.IO. With fixtures or the real backend, the frontend uses same-origin requests and session cookies.

Run `npm run build` for production. Serve `dist/` with an SPA fallback to `index.html` on application routes, and serve `/api` and `/socket.io` on the same origin. The production bundle requires a backend. It contains no fixture gameplay.

See `src/api.ts` for the response shapes and endpoints. Each ready request carries an `Idempotency-Key`. Socket events are notifications to refetch authoritative REST snapshots. All balance and outcome changes happen on the server.

For fixture integration checks, start a fresh development server and run `node tests/fixtures.mjs` in a second terminal. Pass the server URL as an argument if it differs from `http://localhost:5173`.

## Card presentation

Import `PlayingCard`, `CardHand`, and `useDealQueue` from `src/cards/`. A card takes a rank, suit, and face-up state. A hand takes keyed cards and fans them with transform-only spacing transitions.

High Card emits `card_dealt` after settlement and before `round:settled`. The payload includes `tableId`, `roundId`, zero-based `seat`, `nickname`, `card`, and `faceUp`. Games that deal multiple cards to a seat can also supply a distinct `sequence` for each card. Call `enqueue(event)` on receipt and `complete(event)` after presentation finishes. The queue plays one 450 ms animation at a time with a 120 ms pause between cards. It settles cards without motion under reduced-motion preferences. After reload or reconnect, the latest round snapshot supplies the settled result.

## Blackjack

Open The Green Room from the lobby or use `/display/blackjack` for a read-only spectator view. Players bet 50 play chips per hand. Double and Split require another stake, natural Blackjack pays 3:2, and the dealer stands on all 17s. The server controls the countdown, deals and payouts. It sends only the visible dealer card before the reveal.

## Roulette

Open `/roulette` to place play-chip bets or `/display/roulette` for the spectator view. The server owns phase deadlines, the winning number, bet settlement, and the recent-result strip. The wheel uses the server's spin start and duration to land the ball in the specified pocket, including after a late join.
