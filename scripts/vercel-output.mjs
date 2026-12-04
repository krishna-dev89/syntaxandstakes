import { execFileSync } from 'node:child_process';
import { cp, mkdir, writeFile } from 'node:fs/promises';

const output = new URL('../.vercel/output/', import.meta.url);
const backend = process.env.GAME_BACKEND_URL;
const routes = [];
if (backend) {
  const origin = new URL(backend);
  if (origin.protocol !== 'https:' || origin.href !== origin.origin + '/') {
    throw new Error('GAME_BACKEND_URL must be an HTTPS origin without a path.');
  }
  routes.push({ src: '^/(api(?:/.*)?|socket\\.io(?:/.*)?)$', dest: origin.origin + '/$1' });
} else {
  routes.push(
    { src: '^/$', status: 307, headers: { Location: '/practice' } },
    { src: '^/(api|socket\\.io)(?:/.*)?$', status: 503 },
  );
}
routes.push({ handle: 'filesystem' }, { src: '^/.*$', dest: '/index.html' });

execFileSync('npm', ['--prefix', 'frontend', 'run', 'build'], {
  cwd: new URL('../', import.meta.url),
  env: { ...process.env, VITE_PRACTICE_ONLY: backend ? '0' : '1' },
  stdio: 'inherit',
});

await mkdir(output, { recursive: true });
await cp(new URL('../frontend/dist/', import.meta.url), new URL('static/', output), { recursive: true });
await writeFile(new URL('config.json', output), JSON.stringify({ version: 3, routes }, null, 2) + '\n');
