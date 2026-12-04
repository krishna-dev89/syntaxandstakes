import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import { io } from 'socket.io-client';
import { createGameServer } from '../dist/server.js';
import { Store } from '../dist/store.js';
import { rouletteDurationMs } from '../dist/roulette.js';

async function setup(t, draw, graceMs = 30_000, filename = ':memory:', adminToken) {
  const store = new Store(filename, draw);
  const game = createGameServer(store, { graceMs, adminToken });
  game.server.listen(0, '127.0.0.1');
  await once(game.server, 'listening');
  const url = 'http://127.0.0.1:' + game.server.address().port;
  const sockets = [];
  t.after(async () => {
    sockets.forEach(socket => socket.disconnect());
    await game.close();
  });

  async function request(path, { cookie, body, key, origin, token } = {}) {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (token) headers.Authorization = 'Bearer ' + token;
    if (key) headers['Idempotency-Key'] = key;
    if (origin) headers.Origin = origin;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return fetch(url + '/api' + path, {
      headers, method: body === undefined ? 'GET' : 'POST', body: JSON.stringify(body),
    });
  }

  async function signup(nickname) {
    const response = await request('/signup', { body: { nickname } });
    assert.equal(response.status, 201);
    const header = response.headers.get('set-cookie');
    assert.match(header, /HttpOnly/);
    assert.match(header, /SameSite=Lax/);
    assert.deepEqual(await response.json(), { nickname, available: 500, held: 0, activeTableId: null });
    return header.split(';')[0];
  }

  async function connect(cookie) {
    const socket = io(url, { extraHeaders: cookie ? { Cookie: cookie } : undefined, reconnection: false });
    sockets.push(socket);
    await once(socket, 'connect');
    return socket;
  }

  const action = (cookie, table, name, body = {}, key) => request('/tables/' + table + '/' + name, { cookie, body, key });
  const ready = (cookie, table, state = true, key = randomUUID()) => action(cookie, table, 'ready', { ready: state }, key);
  const wallet = async cookie => (await request('/me', { cookie })).json();
  return { db: store.db, request, signup, action, ready, wallet, connect };
}

function checkChips(db, playerCount) {
  const { total } = db.prepare('SELECT SUM(available + held) AS total FROM players').get();
  assert.equal(total, 500 * playerCount);
  const wallets = db.prepare(`
    SELECT p.available, p.held, SUM(t.available_delta) AS ledgerAvailable, SUM(t.held_delta) AS ledgerHeld
    FROM players AS p JOIN chip_transactions AS t ON t.player_id = p.id GROUP BY p.id
  `).all();
  wallets.forEach(row => {
    assert.equal(row.available, row.ledgerAvailable);
    assert.equal(row.held, row.ledgerHeld);
  });
  const rounds = db.prepare(`
    SELECT round_id, SUM(available_delta + held_delta) AS net FROM chip_transactions
    WHERE round_id IS NOT NULL GROUP BY round_id
  `).all();
  rounds.forEach(row => assert.equal(row.net, 0));
}

test('seeds the game tables, grants once, and serializes last-seat and cross-table claims', async t => {
  const { request, signup, action, db } = await setup(t);
  assert.equal((await request('/me')).status, 401);
  const tables = await (await request('/tables')).json();
  assert.deepEqual(tables.map(({ game, capacity, stake }) => [game, capacity, stake]), [
    ['high-card', 4, 25], ['dice-duel', 2, 25], ['high-card', 4, 25], ['dice-duel', 2, 25], ['blackjack', 4, 50],
  ]);
  const a = await signup('Alice');
  const b = await signup('Bobby');
  const c = await signup('Carol');
  assert.equal((await request('/signup', { cookie: a, body: { nickname: 'Another' } })).status, 200);
  const duplicate = await request('/signup', { body: { nickname: '  ALICE ' } });
  assert.equal((await duplicate.json()).code, 'NICKNAME_TAKEN');
  assert.equal((await request('/signup', { origin: 'https://elsewhere.example', body: { nickname: 'Other' } })).status, 403);
  assert.equal((await action(a, 'double-six', 'join')).status, 204);
  const race = await Promise.all([action(b, 'double-six', 'join'), action(c, 'double-six', 'join')]);
  assert.deepEqual(race.map(response => response.status).sort(), [204, 409]);
  assert.equal((await race.find(response => response.status === 409).json()).code, 'TABLE_FULL');
  const remaining = race[0].status === 409 ? b : c;
  const claims = await Promise.all([action(remaining, 'emerald', 'join'), action(remaining, 'velvet', 'join')]);
  assert.deepEqual(claims.map(response => response.status).sort(), [204, 409]);
  assert.equal((await claims.find(response => response.status === 409).json()).code, 'ALREADY_SEATED');
  checkChips(db, 3);
});

test('splits a High Card tie in physical seat order and ignores duplicate ready after settlement', async t => {
  const samples = [12, 24, 0]; // Two aces from distinct suits, then a two.
  const { request, signup, action, ready, wallet, db, connect } = await setup(t, () => samples.shift());
  const a = await signup('Alice');
  const b = await signup('Bobby');
  const c = await signup('Carol');
  const spectator = await connect();
  const privateEvents = [];
  spectator.on('wallet:updated', () => privateEvents.push('wallet'));
  const alice = await connect(a);
  const walletUpdated = once(alice, 'wallet:updated');
  for (const cookie of [a, b, c]) assert.equal((await action(cookie, 'emerald', 'join')).status, 204);
  await walletUpdated;
  assert.equal((await ready(a, 'emerald')).status, 204);
  assert.equal((await ready(b, 'emerald')).status, 204);
  const roundEvent = once(spectator, 'round:settled');
  const retries = await Promise.all([ready(c, 'emerald', true, 'finish'), ready(c, 'emerald', true, 'finish')]);
  assert.deepEqual(retries.map(response => response.status), [204, 204]);
  const [event] = await roundEvent;
  const table = await (await request('/tables/emerald')).json();
  assert.deepEqual(event, { tableId: 'emerald', roundId: table.latestRound.id });
  assert.deepEqual(table.latestRound.entries.map(entry => entry.payout), [38, 37, 0]);
  assert.deepEqual(table.latestRound.winners, ['Alice', 'Bobby']);
  assert.equal(new Set(table.latestRound.entries.map(({ card }) => card.rank + card.suit)).size, 3);
  assert.ok(table.seats.every(seat => !seat.ready));
  assert.equal((await ready(c, 'emerald', true, 'finish')).status, 204);
  assert.equal((await ready(c, 'emerald', false, 'finish')).status, 409);
  assert.equal((await wallet(c)).held, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM rounds').get().count, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM chip_transactions WHERE kind = 'hold'").get().count, 3);
  assert.deepEqual(privateEvents, []);
  checkChips(db, 3);
});

test('refunds Dice Duel ties and conserves chips through losses and insufficient funds', async t => {
  let rolls = [1, 6, 2, 5];
  const { request, signup, action, ready, wallet, db } = await setup(t, () => rolls.shift());
  const a = await signup('Alice');
  const b = await signup('Bobby');
  for (const cookie of [a, b]) assert.equal((await action(cookie, 'double-six', 'join')).status, 204);

  const round = async () => {
    assert.equal((await ready(a, 'double-six')).status, 204);
    assert.equal((await ready(b, 'double-six')).status, 204);
    checkChips(db, 2);
  };
  await round();
  const { latestRound } = await (await request('/display')).json();
  assert.equal(latestRound.refunded, true);
  assert.deepEqual(latestRound.winners, []);
  assert.deepEqual(latestRound.entries.map(({ dice, payout }) => [dice, payout]), [[[1, 6], 25], [[2, 5], 25]]);
  for (let i = 0; i < 20; i++) {
    rolls = [1, 1, 6, 6];
    await round();
  }
  const failure = await ready(a, 'double-six');
  assert.equal(failure.status, 409);
  assert.equal((await failure.json()).code, 'INSUFFICIENT_CHIPS');
  assert.deepEqual(await wallet(a), { nickname: 'Alice', available: 0, held: 0, activeTableId: 'double-six' });
  checkChips(db, 2);
});

test('unready and leave refund held chips and leaving can settle the remaining ready players', async t => {
  const { signup, action, ready, wallet, db } = await setup(t, () => 0);
  const a = await signup('Alice');
  const b = await signup('Bobby');
  const c = await signup('Carol');
  assert.equal((await action(a, 'emerald', 'join')).status, 204);
  assert.equal((await ready(a, 'emerald')).status, 204);
  assert.equal((await wallet(a)).held, 25);
  assert.equal((await ready(a, 'emerald', false)).status, 204);
  assert.equal((await wallet(a)).available, 500);
  assert.equal((await ready(a, 'emerald')).status, 204);
  assert.equal((await action(a, 'emerald', 'leave')).status, 204);
  assert.deepEqual(await wallet(a), { nickname: 'Alice', available: 500, held: 0, activeTableId: null });

  for (const cookie of [a, b, c]) assert.equal((await action(cookie, 'emerald', 'join')).status, 204);
  assert.equal((await ready(a, 'emerald')).status, 204);
  assert.equal((await ready(b, 'emerald')).status, 204);
  assert.equal((await action(c, 'emerald', 'leave')).status, 204);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM rounds').get().count, 1);
  checkChips(db, 3);
});

test('multiple sockets keep a seat alive, reconnect cancels recovery, and final expiry refunds', async t => {
  const graceMs = 300;
  const { signup, action, ready, wallet, db, connect } = await setup(t, undefined, graceMs);
  const a = await signup('Alice');
  const first = await connect(a);
  const second = await connect(a);
  assert.equal((await action(a, 'emerald', 'join')).status, 204);
  assert.equal((await ready(a, 'emerald')).status, 204);
  first.disconnect();
  await sleep(graceMs * 2);
  assert.equal((await wallet(a)).held, 25);
  second.disconnect();
  const reconnected = await connect(a);
  await sleep(graceMs * 2);
  assert.equal((await wallet(a)).held, 25);

  const spectator = await connect();
  const update = once(spectator, 'table:updated', { signal: AbortSignal.timeout(2500) });
  reconnected.disconnect();
  assert.deepEqual(await update, [{ tableId: 'emerald' }]);
  assert.deepEqual(await wallet(a), { nickname: 'Alice', available: 500, held: 0, activeTableId: null });
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM chip_transactions WHERE kind = 'disconnect'").get().count, 1);
  checkChips(db, 1);
});

test('restart preserves sessions, held chips and recovery deadline', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'fest-db-'));
  try {
    const file = join(directory, 'fest.sqlite');
    const first = new Store(file);
    const { token } = first.signup('Alice');
    const player = first.auth(token);
    first.join(player, 'emerald', null);
    first.ready(player, 'emerald', true, 'before-restart');
    first.db.close();

    const reopened = new Store(file);
    try {
      assert.equal(reopened.auth(token), player);
      assert.equal(reopened.wallet(player).held, 25);
      reopened.recoverAfterRestart(1000);
      reopened.recoverAfterRestart(2000);
      assert.deepEqual(reopened.recover(999), []);
      assert.equal(reopened.recover(1000).length, 1);
      assert.equal(reopened.wallet(player).available, 500);
      assert.deepEqual(reopened.recover(2000), []);
      checkChips(reopened.db, 1);
    } finally {
      reopened.db.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('Blackjack Socket.IO deals are paced, versioned, and reconnect snapshots hide the hole card', { timeout: 8000 }, async t => {
  const { signup, action, ready, connect, request } = await setup(t);
  const player = await signup('Alice');
  assert.equal((await action(player, 'blackjack', 'join')).status, 204);
  const socket = await connect(player);
  const initial = once(socket, 'table_state', { signal: AbortSignal.timeout(4000) });
  socket.emit('blackjack:subscribe', 'blackjack');
  assert.equal((await initial)[0].phase, 'BETTING');
  const deals = [];
  const firstFour = new Promise(resolve => {
    socket.on('card_dealt', event => {
      deals.push({ ...event, receivedAt: performance.now() });
      if (deals.length === 4) resolve();
    });
  });
  assert.equal((await ready(player, 'blackjack')).status, 204);
  await firstFour;
  assert.deepEqual(deals.slice(0, 4).map(event => event.target), ['player', 'dealer', 'player', 'dealer']);
  for (let i = 1; i < 4; i++) {
    assert.equal(deals[i].seq, deals[i - 1].seq + 1);
    assert.ok(deals[i].receivedAt - deals[i - 1].receivedAt >= 500);
  }
  assert.equal(deals[3].card, null);
  assert.deepEqual(deals[3].players[0].hands[0].legal_actions, []);
  const viewer = await connect();
  const resumed = once(viewer, 'table_state', { signal: AbortSignal.timeout(4000) });
  viewer.emit('blackjack:subscribe', 'blackjack');
  const [snapshot] = await resumed;
  assert.ok(snapshot.seq >= deals[3].seq);
  assert.equal(snapshot.dealer.cards[1], null);
  assert.equal(snapshot.shoe, undefined);
  assert.deepEqual(snapshot.legal_actions, []);
  const stale = await action(player, 'blackjack', 'blackjack', { roundId: '0', version: 0, action: 'hit' }, 'stale-hit');
  assert.equal(stale.status, 409);
  assert.equal((await (await request('/tables/blackjack/blackjack')).json()).shoe, undefined);
});

test('roulette broadcasts one shared spin and sends the committed wallet privately', { timeout: 8000 }, async t => {
  const { request, signup, connect, wallet, db } = await setup(t);
  const cookie = await signup('Alice');
  const player = await connect(cookie);
  const spectator = await connect();
  async function subscribe(socket) {
    const next = once(socket, 'table_state', { signal: AbortSignal.timeout(2000) });
    socket.emit('roulette:subscribe');
    return (await next)[0];
  }
  const open = await subscribe(player);
  assert.equal(open.phase, 'betting_open');
  assert.equal((await subscribe(spectator)).round_id, open.round_id);
  const balanceEvents = [];
  spectator.on('balance_update', state => balanceEvents.push(state));
  const wager = { round_id: open.round_id, bet: { type: 'red' }, wager: 10 };
  const heldEvent = once(player, 'balance_update', { signal: AbortSignal.timeout(2000) });
  assert.equal((await request('/roulette/bets', { cookie, body: wager, key: 'red' })).status, 201);
  assert.equal((await heldEvent)[0].held, 10);
  assert.equal((await request('/roulette/bets', { cookie, body: wager, key: 'red' })).status, 200);
  assert.deepEqual((await (await request('/roulette')).json()).my_bets, []);
  function expire() {
    const now = Date.now();
    db.prepare('UPDATE roulette_rounds SET phase_started_at = ?, phase_ends_at = ? WHERE id = ?')
      .run(now - 1, now, open.round_id);
  }
  const closed = once(player, 'table_state', { signal: AbortSignal.timeout(2000) });
  expire();
  assert.equal((await closed)[0].phase, 'no_more_bets');
  const firstSpin = once(player, 'spin_started', { signal: AbortSignal.timeout(2000) });
  const secondSpin = once(spectator, 'spin_started', { signal: AbortSignal.timeout(2000) });
  expire();
  const [spin] = await firstSpin;
  assert.deepEqual(spin, (await secondSpin)[0]);
  assert.ok(spin.winning_number >= 0 && spin.winning_number <= 36);
  assert.equal(spin.phase_ends_at_ms - spin.spin_started_at_ms, spin.spin_duration_ms);
  assert.equal(spin.spin_duration_ms, rouletteDurationMs.spinning);
  assert.equal(spin.spin_started_at_ms - spin.server_time_ms, 250);
  const reconnected = await connect();
  const snapshot = await subscribe(reconnected);
  assert.equal(snapshot.winning_number, spin.winning_number);
  assert.equal(snapshot.phase_ends_at_ms, spin.phase_ends_at_ms);

  const result = once(spectator, 'spin_result', { signal: AbortSignal.timeout(2000) });
  const settledBalance = once(player, 'balance_update', { signal: AbortSignal.timeout(2000) });
  expire();
  assert.equal((await result)[0].winning_number, spin.winning_number);
  const [balance] = await settledBalance;
  const persisted = await wallet(cookie);
  assert.equal(balance.available, persisted.available);
  assert.equal(balance.held, 0);
  assert.equal(persisted.held, 0);
  assert.deepEqual(balanceEvents, []);
});

test('verifies a committed round and protects administrative wallet changes', async t => {
  const token = randomUUID();
  const { db, request, signup, action, ready, wallet } = await setup(t, undefined, 30_000, ':memory:', token);
  const alice = await signup('Alice');
  const bobby = await signup('Bobby');
  const { fairness } = await (await request('/tables/emerald')).json();
  const proofUrl = '/rounds/' + fairness.round_id + '/verify';
  const pending = await (await request(proofUrl)).json();
  assert.equal(pending.commitment, fairness.commitment);
  assert.equal(pending.server_seed, undefined);
  await action(alice, 'emerald', 'join');
  await action(bobby, 'emerald', 'join');
  await ready(alice, 'emerald');
  await ready(bobby, 'emerald');
  const verified = await (await request(proofUrl)).json();
  assert.equal(verified.verified, true);
  assert.equal(createHash('sha256').update(Buffer.from(verified.server_seed, 'hex')).digest('hex'), fairness.commitment);
  assert.equal(db.prepare('SELECT count(*) AS count FROM bets WHERE round_id = ?').get(fairness.round_id).count, 2);
  assert.throws(() => db.exec('DELETE FROM chip_transactions'), /append-only/);

  const topUp = { body: { nickname: 'Alice', chips: 100 }, key: 'alice-top-up' };
  const before = (await wallet(alice)).available;
  assert.equal((await request('/admin/wallets/top-up', topUp)).status, 401);
  for (let retry = 0; retry < 2; retry++) {
    const response = await request('/admin/wallets/top-up', { ...topUp, token });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).available, before + 100);
  }
  await ready(alice, 'emerald');
  assert.equal((await request('/admin/tables/emerald/close', { body: {}, key: 'close-emerald', token })).status, 204);
  assert.equal((await wallet(alice)).held, 0);
  assert.equal((await action(alice, 'emerald', 'join')).status, 409);
});

test('roulette holds block cross-table spending and repeated actions hit the player rate limit', async t => {
  const { request, signup, action, ready } = await setup(t);
  const cookie = await signup('Alice');
  const { round_id } = await (await request('/roulette')).json();
  assert.equal((await request('/roulette/bets', {
    cookie, key: 'all-chips', body: { round_id, wager: 500, bet: { type: 'red' } },
  })).status, 201);
  assert.equal((await action(cookie, 'emerald', 'join')).status, 204);
  assert.equal((await ready(cookie, 'emerald')).status, 409);
  for (let i = 0; i < 57; i++) {
    assert.equal((await action(cookie, 'emerald', 'join')).status, 204);
  }
  assert.equal((await action(cookie, 'emerald', 'join')).status, 429);
});
