# Syntax & Stakes

Play High Card, Dice Duel, Blackjack, and European Roulette with play chips. The Practice page includes two computer players, Lark and Rook, and an alternating two-interviewer challenge. Practice games run in the browser with their own balances.

## Local development

See the [frontend](frontend/README.md) and [backend](backend/README.md) instructions. For an all-in-one production-style server, build the frontend and backend, then start the backend on Node.js 22.13 or newer with a persistent directory for `DB_PATH`.

## Vercel

Import the repository with its root directory set to the repository root. The configured build publishes the frontend and supports direct navigation to game routes.

Set `GAME_BACKEND_URL` to the HTTPS origin of the running Express service for live multiplayer. Run that service on a persistent Node.js host with SQLite storage, and set `APP_ORIGIN` to the public Vercel URL and `SECURE_COOKIES=1`. Keep the database on a persistent volume. The Vercel build routes `/api` and `/socket.io` to that origin. With no backend origin configured, Practice, the Interview, and Roast My Form remain available.
