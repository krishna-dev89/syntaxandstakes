import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { io } from 'socket.io-client';

const base = process.argv[2] ?? 'http://localhost:5173';
const sockets = [];
const suffix = randomUUID().slice(0, 6);

async function client(name) {
  const response = await fetch(base + '/api/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: new URL(base).origin },
    body: JSON.stringify({ nickname: name + '-' + suffix }),
  });
  assert.equal(response.status, 201);
  assert.equal((await response.json()).available, 500);
  const cookie = response.headers.get('set-cookie').split(';')[0];
  const socket = io(base, { extraHeaders: { Cookie: cookie, Origin: new URL(base).origin }, autoConnect: false });
  sockets.push(socket);
  const connected = event(socket, 'connect');
  socket.connect();
  await connected;

  return {
    socket,
    request: (path, body, headers) => fetch(base + '/api' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Cookie: cookie, Origin: new URL(base).origin, 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  };
}

function event(socket, name) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off(name, listener);
      reject(new Error('Timed out waiting for ' + name));
    }, 5000);
    function listener(data) {
      clearTimeout(timeout);
      resolve(data);
    }
    socket.once(name, listener);
  });
}

const mutate = async (player, table, action, body = {}, headers) => {
  const response = await player.request('/tables/' + table + '/' + action, body, headers);
  assert.ok(response.ok, await response.text());
};

async function play(table, first, second) {
  const resumed = event(first.socket, 'connect');
  first.socket.io.engine.close();
  await resumed;
  assert.equal((await (await first.request('/me')).json()).activeTableId, table);

  const walletUpdate = event(first.socket, 'wallet:updated');
  await mutate(first, table, 'ready', { ready: true }, { 'Idempotency-Key': randomUUID() });
  await walletUpdate;
  const reloaded = await (await first.request('/me')).json();
  assert.equal(reloaded.held, 25);

  const deals = [];
  const recordDeal = deal => deals.push(deal);
  first.socket.on('card_dealt', recordDeal);
  const settled = event(first.socket, 'round:settled');
  const key = { 'Idempotency-Key': randomUUID() };
  await mutate(second, table, 'ready', { ready: true }, key);
  const result = await settled;
  await mutate(second, table, 'ready', { ready: true }, key);

  const tableState = await (await first.request('/tables/' + table)).json();
  first.socket.off('card_dealt', recordDeal);
  assert.equal(tableState.latestRound.id, result.roundId);
  assert.deepEqual(deals, tableState.latestRound.entries.flatMap((entry, seat) => entry.card ? [{
    tableId: table, roundId: result.roundId, seat, nickname: entry.nickname, card: entry.card, faceUp: true,
  }] : []));
  assert.ok(tableState.seats.every(seat => !seat.ready));
  assert.ok(tableState.latestRound.entries.every(entry => table === 'emerald' ? entry.card : entry.dice?.length === 2));
  assert.equal(tableState.latestRound.entries.reduce((sum, entry) => sum + entry.payout, 0), 50);
  for (const player of [first, second]) {
    assert.equal((await (await player.request('/me')).json()).held, 0);
    await mutate(player, table, 'leave');
  }
  const display = await (await first.request('/display')).json();
  assert.equal(display.latestRound.id, result.roundId);
  assert.equal(display.leaderboard.reduce((sum, player) => sum + player.chips, 0), 1500);
}

try {
  const [first, second, third] = await Promise.all(['Ace', 'Deuce', 'Chip'].map(client));
  const update = event(second.socket, 'table:updated');
  await mutate(first, 'double-six', 'join');
  assert.equal((await update).tableId, 'double-six');

  const claims = await Promise.all([second, third].map(player => player.request('/tables/double-six/join', {})));
  assert.equal(claims.filter(response => response.ok).length, 1);
  assert.equal(claims.filter(response => response.status === 409).length, 1);
  assert.equal((await claims.find(response => response.status === 409).json()).code, 'TABLE_FULL');
  const partner = claims[0].ok ? second : third;
  await play('double-six', first, partner);

  await Promise.all([first, partner].map(player => mutate(player, 'emerald', 'join')));
  await play('emerald', first, partner);

  assert.equal((await fetch(base + '/api/me')).status, 401);
  console.log('Passed: last-seat race, both games, reload, reconnect, ready retries, wallet conservation, leaderboard, and session expiry.');
} finally {
  sockets.forEach(socket => socket.disconnect());
}
