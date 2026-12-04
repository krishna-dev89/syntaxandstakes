import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  blackjackView, dealMs, dealerPauseMs, handTotal, initialBlackjack, legalActions, needsShoe,
  shuffledShoe, stepBlackjack, turnMs,
} from '../dist/blackjack.js';
import { Store } from '../dist/store.js';

const card = rank => ({ rank, suit: '♠' });
const alice = { playerId: 'alice', nickname: 'Alice', position: 1 };
const bobby = { playerId: 'bobby', nickname: 'Bobby', position: 3 };

function simulate(ranks, players = [alice]) {
  const shoe = shuffledShoe(() => 0);
  shoe.splice(0, ranks.length, ...ranks.map(card));
  let now = 0;
  let state = initialBlackjack();
  const timeline = [];
  function step(command, at = now, available = 100) {
    const old = structuredClone(state);
    const update = stepBlackjack(state, command, at, available);
    assert.deepEqual(state, old, 'inputs are never mutated');
    assert.equal(update.state.seq, state.seq + 1);
    state = update.state;
    now = at;
    timeline.push({ time: now, event: update.event });
    return update;
  }
  step({ type: 'bet', wager: 50, freshShoe: shoe, players });
  const tick = () => step({ type: 'tick' }, state.dueAt);
  return {
    timeline, step, tick,
    get state() { return state; },
    get now() { return now; },
    until(predicate) {
      for (let i = 0; i < 30 && !predicate(state); i++) tick();
      assert.ok(predicate(state), 'expected state reached');
    },
  };
}

test('six-deck shoe retains all cards and reshuffles at the cut card', () => {
  const shoe = shuffledShoe(n => n - 1);
  assert.equal(shoe.length, 312);
  assert.equal(new Set(shoe.map(card => card.rank + card.suit)).size, 52);
  assert.equal(shoe.filter(card => card.rank === 'A' && card.suit === '♠').length, 6);
  const state = { ...initialBlackjack(), shoe, cursor: 233 };
  assert.equal(needsShoe(state), false);
  assert.equal(needsShoe({ ...state, cursor: 234 }), true);
  const command = { type: 'bet', wager: 50, players: [alice] };
  assert.equal(stepBlackjack(state, command, 0, 50).state.cursor, 233);
  assert.throws(() => stepBlackjack({ ...state, cursor: 234 }, command, 0, 50), /fresh/);
  assert.equal(stepBlackjack({ ...state, cursor: 234 }, { ...command, freshShoe: shoe }, 0, 50).state.cursor, 0);
});

test('deals one card per tick, hides the hole card, and stands on soft 17', () => {
  const game = simulate(['10', 'A', '8', '6']);
  assert.throws(() => game.step({ type: 'tick' }, dealMs - 1), /No step/);
  game.until(state => state.phase === 'PLAYER_TURNS');
  const deals = game.timeline.filter(row => row.event.type === 'card_dealt');
  assert.deepEqual(deals.map(row => row.time), [600, 1200, 1800, 2400]);
  assert.equal(deals[3].event.card, null);
  assert.equal(blackjackView(game.state, 100, 'alice').dealer.cards[1], null);
  assert.equal(handTotal([card('A'), card('6')]), 17);
  game.step({ type: 'stand' });
  game.until(state => state.phase === 'SETTLEMENT');
  assert.equal(game.state.cursor, 4);
  assert.deepEqual(game.state.results, [{ outcome: 'win', payout: 100 }]);
  game.tick();
  assert.equal(game.state.phase, 'BETTING');
});

test('split hands, double, dealer draws and timeout advance in order', () => {
  const game = simulate(['8', '10', '8', '6', '3', '2', '10', '2']);
  game.until(state => state.phase === 'PLAYER_TURNS');
  assert.deepEqual(legalActions(game.state, 49, 0), ['hit', 'stand']);
  assert.equal(game.step({ type: 'split' }).debit, 50);
  assert.deepEqual(legalActions(game.state, 100, 0), []);
  const left = game.tick();
  const right = game.tick();
  assert.equal(left.event.hand, 0);
  assert.equal(right.event.hand, 1);
  game.tick();
  assert.deepEqual(legalActions(game.state, 100, 0), ['hit', 'stand', 'double']);
  assert.equal(game.step({ type: 'double' }).debit, 50);
  game.tick();
  game.tick();
  assert.equal(game.state.activeHand, 1);
  assert.equal(game.state.dueAt - game.now, turnMs);
  assert.throws(() => game.step({ type: 'hit' }, game.state.dueAt), /cannot/);
  game.tick();
  assert.equal(game.state.phase, 'DEALER_TURN');
  game.until(state => state.phase === 'SETTLEMENT');
  assert.deepEqual(game.state.results, [{ outcome: 'win', payout: 200 }, { outcome: 'loss', payout: 0 }]);
  assert.deepEqual(game.timeline.filter(({ event }) => event.target === 'dealer').map(({ event }) => event.card?.rank),
    ['10', undefined, '6', '2']);
});

test('natural pays 3:2, equal scores push, and split aces draw only once', () => {
  for (const [cards, expected] of [
    [['A', '10', 'K', '7'], [{ outcome: 'blackjack', payout: 125 }]],
    [['A', 'A', 'K', 'Q'], [{ outcome: 'push', payout: 50 }]],
    [['9', '10', '8', '7'], [{ outcome: 'push', payout: 50 }]],
    [['10', 'A', '9', 'K'], [{ outcome: 'loss', payout: 0 }]],
  ]) {
    const game = simulate(cards);
    game.until(state => state.phase === 'PLAYER_TURNS');
    if (legalActions(game.state, 100, 0).includes('stand')) game.step({ type: 'stand' });
    game.until(state => state.phase === 'SETTLEMENT');
    assert.deepEqual(game.state.results, expected);
  }
  const split = simulate(['A', '10', 'A', '7', 'K', '8']);
  split.until(state => state.phase === 'PLAYER_TURNS');
  split.step({ type: 'split' });
  split.until(state => state.phase === 'SETTLEMENT');
  assert.deepEqual(split.state.results, [{ outcome: 'win', payout: 100 }, { outcome: 'win', payout: 100 }]);
});

test('player turns follow seat order and only the active owner receives legal actions', () => {
  const game = simulate(['8', '10', '10', '8', '9', '7'], [alice, bobby]);
  game.until(state => state.phase === 'PLAYER_TURNS');
  const first = blackjackView(game.state, 100, 'alice', game.now);
  assert.equal(first.turn.position, 1);
  assert.deepEqual(first.players[0].hands[0].legal_actions, ['hit', 'stand', 'double', 'split']);
  assert.deepEqual(first.players[1].hands[0].legal_actions, []);
  assert.deepEqual(blackjackView(game.state, 100, 'bobby', game.now).legal_actions, []);
  game.step({ type: 'stand' });
  const second = blackjackView(game.state, 100, 'bobby', game.now);
  assert.equal(second.turn.position, 3);
  assert.ok(second.legal_actions.includes('stand'));
});

test('SQLite persists the shoe and settles escrow once with stale actions rejected', () => {
  const store = new Store(':memory:');
  try {
    const player = store.auth(store.signup('Alice').token);
    store.join(player, 'blackjack', null);
    store.ready(player, 'blackjack', true, 'one');
    assert.equal(store.wallet(player).held, 50);
    const snapshot = () => store.blackjack('blackjack', player);
    const proofId = snapshot().fairness.round_id;
    assert.equal(store.verifyRound(proofId).status, 'committed');
    assert.throws(() => store.blackjackAction(player, 'blackjack', '0', 0, 'stand'), /advanced/);
    for (let i = 0; i < 30 && snapshot().phase !== 'BETTING'; i++) {
      store.advanceBlackjackTables(snapshot().nextEventAt);
    }
    assert.equal(snapshot().phase, 'BETTING');
    assert.equal(store.wallet(player).held, 0);
    assert.equal(store.db.prepare('SELECT COUNT(*) AS count FROM rounds').get().count, 1);
    assert.deepEqual(store.advanceBlackjackTables(Date.now() + 100_000), []);
    const persisted = JSON.parse(store.db.prepare('SELECT state FROM blackjack_games').get().state);
    store.ready(player, 'blackjack', true, 'two');
    const next = JSON.parse(store.db.prepare('SELECT state FROM blackjack_games').get().state);
    assert.notDeepEqual(next.shoe, persisted.shoe);
    assert.equal(next.cursor, 0);
    assert.equal(store.verifyRound(proofId).verified, true);
  } finally {
    store.db.close();
  }
});

test('a busted hand has a bust outcome and the dealer still finishes its draw', () => {
  const game = simulate(['10', '5', '8', '6', '9', '6']);
  game.until(state => state.phase === 'PLAYER_TURNS');
  game.step({ type: 'hit' });
  game.until(state => state.phase === 'DEALER_TURN');
  assert.equal(game.state.dueAt - game.now, dealerPauseMs);
  game.until(state => state.phase === 'SETTLEMENT');
  assert.equal(handTotal(game.state.dealer), 17);
  assert.deepEqual(game.state.results, [{ outcome: 'bust', payout: 0 }]);
});

test('hit emits exactly one card, locks actions during the reveal, and busts', () => {
  const game = simulate(['10', '10', '6', '7', 'K']);
  game.until(state => state.phase === 'PLAYER_TURNS');
  const hit = game.step({ type: 'hit' });
  assert.equal(hit.event.type, 'card_dealt');
  assert.equal(hit.event.card.rank, 'K');
  assert.throws(() => game.step({ type: 'hit' }), /cannot/);
  assert.deepEqual(blackjackView(game.state, 100, 'alice', game.now).legal_actions, []);
  game.until(state => state.phase === 'SETTLEMENT');
  assert.deepEqual(game.state.results, [{ outcome: 'bust', payout: 0 }]);
});
