import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseRouletteBet, rouletteDurationMs, roulettePayout } from '../dist/roulette.js';
import { Store } from '../dist/store.js';

test('European roulette pays the stake plus the stated odds and zero beats every outside bet', () => {
  for (const [bet, number, expected] of [
    [{ type: 'straight', numbers: [0] }, 0, 36],
    [{ type: 'split', numbers: [0, 3] }, 0, 18],
    [{ type: 'street', numbers: [6, 4, 5] }, 5, 12],
    [{ type: 'street', numbers: [0, 2, 3] }, 0, 12],
    [{ type: 'corner', numbers: [1, 2, 4, 5] }, 5, 9],
    [{ type: 'corner', numbers: [0, 1, 2, 3] }, 0, 9],
    [{ type: 'dozen', index: 3 }, 36, 3],
    [{ type: 'column', index: 2 }, 35, 3],
    [{ type: 'red' }, 19, 2],
    [{ type: 'black' }, 28, 2],
    [{ type: 'odd' }, 35, 2],
    [{ type: 'even' }, 34, 2],
    [{ type: 'low' }, 18, 2],
    [{ type: 'high' }, 19, 2],
  ]) {
    const selection = parseRouletteBet(bet);
    assert.ok(selection, JSON.stringify(bet));
    assert.equal(roulettePayout(selection, 10, number), expected * 10);
    if (!('numbers' in selection)) assert.equal(roulettePayout(selection, 10, 0), 0);
  }
});

test('rejects off-board, wraparound, repeated, or noncontiguous selections', () => {
  for (const selection of [
    { type: 'straight', numbers: [37] }, { type: 'straight', numbers: ['0'] },
    { type: 'split', numbers: [3, 4] }, { type: 'split', numbers: [0, 4] },
    { type: 'street', numbers: [2, 3, 4] }, { type: 'street', numbers: [0, 1, 3] },
    { type: 'corner', numbers: [3, 4, 6, 7] }, { type: 'corner', numbers: [1, 2, 4, 4] },
    { type: 'column', index: 0 }, { type: 'dozen', index: 4 }, { type: 'toString', numbers: [1] },
  ]) assert.equal(parseRouletteBet(selection), null, JSON.stringify(selection));
});

test('round deadlines, idempotency, and settlement are restart-safe and atomic', () => {
  const directory = mkdtempSync(join(tmpdir(), 'fest-roulette-'));
  const filename = join(directory, 'fest.sqlite');
  let store = new Store(filename);
  try {
    const alice = store.auth(store.signup('Alice').token);
    const bobby = store.auth(store.signup('Bobby').token);
    const { state: open } = store.advanceRoulette(1000);
    assert.equal(open.phase, 'betting_open');
    assert.equal(open.phase_ends_at_ms, 21_000);
    const first = store.placeRouletteBet(alice, open.round_id, { type: 'straight', numbers: [0] }, 10, 'one', 20_999);
    store.placeRouletteBet(alice, open.round_id, { type: 'red' }, 5, 'two', 20_999);
    store.placeRouletteBet(bobby, open.round_id, { type: 'split', numbers: [3, 0] }, 20, 'three', 20_999);
    assert.equal(store.wallet(alice).available, 485);
    assert.equal(store.wallet(alice).held, 15);
    assert.throws(() => store.placeRouletteBet(alice, open.round_id, { type: 'red' }, 500, 'big', 20_999),
      { code: 'INSUFFICIENT_CHIPS' });
    assert.throws(() => store.placeRouletteBet(alice, open.round_id, { type: 'red' }, 1, 'late', 21_000),
      { code: 'BETTING_CLOSED' });
    assert.equal(store.advanceRoulette(20_999), undefined);
    const { state: closed } = store.advanceRoulette(21_000);
    assert.equal(closed.phase, 'no_more_bets');
    assert.equal(closed.phase_ends_at_ms, 23_000);
    assert.equal(closed.winning_number, undefined);
    const { state: spin } = store.advanceRoulette(23_000, max => {
      assert.equal(max, 37);
      return 0;
    });
    assert.equal(spin.phase, 'spinning');
    assert.equal(spin.spin_started_at_ms, 23_250);
    assert.equal(spin.spin_duration_ms, rouletteDurationMs.spinning);
    const settleAt = 23_250 + rouletteDurationMs.spinning;
    assert.equal(spin.phase_ends_at_ms, settleAt);
    assert.equal(spin.winning_number, 0);

    store.db.close();
    store = new Store(filename);
    assert.equal(store.rouletteSnapshot(settleAt - 100).winning_number, 0);
    assert.equal(store.advanceRoulette(settleAt - 1), undefined);
    store.db.exec(`
      CREATE TRIGGER block_second_settlement BEFORE INSERT ON chip_transactions
      WHEN NEW.kind = 'settlement' AND NEW.roulette_round_id IS NOT NULL AND
        (SELECT COUNT(*) FROM chip_transactions WHERE kind = 'settlement' AND roulette_round_id = NEW.roulette_round_id) > 0
      BEGIN SELECT RAISE(ABORT, 'forced rollback'); END;
    `);
    assert.throws(() => store.advanceRoulette(settleAt), /forced rollback/);
    assert.equal(store.rouletteSnapshot(settleAt).phase, 'spinning');
    assert.equal(store.wallet(alice).available, 485);
    assert.equal(store.wallet(bobby).held, 20);
    assert.ok(store.rouletteBets(alice, open.round_id).every(bet => bet.payout === null));
    store.db.exec('DROP TRIGGER block_second_settlement');

    const settled = store.advanceRoulette(settleAt, () => assert.fail('Do not redraw at settlement'));
    assert.equal(settled.state.phase, 'result');
    assert.deepEqual(settled.state.recent_numbers, [0]);
    assert.equal(settled.state.phase_ends_at_ms, settleAt + 5000);
    assert.deepEqual(new Set(settled.players), new Set([alice, bobby]));
    assert.deepEqual([open.seq, closed.seq, spin.seq, settled.state.seq], [1, 2, 3, 4]);
    assert.deepEqual(store.rouletteBets(alice, open.round_id).map(bet => bet.payout), [360, 0]);
    assert.equal(store.wallet(alice).available, 845);
    assert.equal(store.wallet(bobby).available, 840);
    assert.equal(store.wallet(alice).held + store.wallet(bobby).held, 0);
    assert.equal(store.advanceRoulette(settleAt + 1), undefined);
    assert.equal(store.db.prepare("SELECT count(*) AS n FROM chip_transactions WHERE kind = 'settlement' AND roulette_round_id = ?").get(open.round_id).n, 2);
    const next = store.advanceRoulette(settleAt + 5000).state;
    assert.equal(next.round_id, open.round_id + 1);
    assert.equal(next.seq, 5);
    assert.deepEqual(store.placeRouletteBet(alice, open.round_id, { type: 'straight', numbers: [0] }, 10, 'one', settleAt + 5000),
      { id: first.id, replayed: true });
    assert.throws(() => store.placeRouletteBet(alice, next.round_id, { type: 'red' }, 10, 'one', settleAt + 5000),
      { code: 'IDEMPOTENCY_CONFLICT' });
    assert.equal(store.wallet(alice).available, 845);
  } finally {
    store.db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
