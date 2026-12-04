import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGameServer } from './server.ts';
import { Store } from './store.ts';

const port = Number(process.env.PORT ?? 3001);
const graceMs = Number(process.env.DISCONNECT_GRACE_MS ?? 30_000);
if (!Number.isSafeInteger(graceMs) || graceMs < 1) throw new Error('DISCONNECT_GRACE_MS must be a positive integer.');
const filename = process.env.DB_PATH ?? fileURLToPath(new URL('../data/fest.sqlite', import.meta.url));
if (filename !== ':memory:') mkdirSync(dirname(resolve(filename)), { recursive: true });
const game = createGameServer(new Store(filename), {
  graceMs,
  adminToken: process.env.ADMIN_TOKEN,
  origin: process.env.APP_ORIGIN ? new URL(process.env.APP_ORIGIN).origin : undefined,
  secureCookies: process.env.SECURE_COOKIES === '1' || process.env.NODE_ENV === 'production',
  frontendDir: fileURLToPath(new URL('../../frontend/dist/', import.meta.url)),
});

game.server.listen(port, process.env.HOST ?? '127.0.0.1', () => {
  console.log('Game server listening', game.server.address());
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => { void game.close(); });
}
