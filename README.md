# Syntax & Stakes

Play High Card, Dice Duel, Blackjack, and European Roulette with play chips. The Practice page includes two computer players, Lark and Rook, and an alternating two-interviewer challenge. Practice games run in the browser with their own balances.

## Local development

See the [frontend](frontend/README.md) and [backend](backend/README.md) instructions. For an all-in-one production-style server, build the frontend and backend, then start the backend on Node.js 22.13 or newer with a persistent directory for `DB_PATH`.

## Vercel

For GitHub deployments, set the Vercel project’s Root Directory to `frontend` and enable **Include source files outside of the Root Directory in the Build Step**. The frontend configuration builds the standalone site and opens the casino lobby.

For a prebuilt deployment, prepare Vercel’s output from the repository root:

```sh
npm ci --prefix frontend
node scripts/vercel-output.mjs
```

Copy `.vercel/output` into a clean deployment directory under its own `.vercel/`, then run `vercel deploy --prebuilt` from that directory. This publishes the compiled frontend with direct navigation to game routes.

Set `GAME_BACKEND_URL` before running the output script to connect live multiplayer. Use the HTTPS origin of the Express service on a persistent Node.js host with SQLite storage. Set `APP_ORIGIN` on that service to the public Vercel URL and `SECURE_COOKIES=1`. Keep the database on a persistent volume. The Vercel output routes `/api` and `/socket.io` to that origin. With no backend origin configured, Practice, the Interview, and Roast My Form remain available.
