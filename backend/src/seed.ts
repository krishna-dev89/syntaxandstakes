import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ApiError, Store } from './store.ts';

const filename = process.env.DB_PATH ?? fileURLToPath(new URL('../data/fest.sqlite', import.meta.url));
if (filename !== ':memory:') mkdirSync(dirname(resolve(filename)), { recursive: true });
const store = new Store(filename);

try {
  for (const nickname of ['Demo Alice', 'Demo Bobby', 'Demo Casey', 'Demo Drew']) {
    try {
      store.signup(nickname);
      console.log(`Created ${nickname} with 500 chips.`);
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'NICKNAME_TAKEN') throw error;
      console.log(`${nickname} already exists.`);
    }
  }
} finally {
  store.db.close();
}
