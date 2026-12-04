import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { playRound } from './game.ts';
import type { GameTable, Round } from './game.ts';

import { BlackjackError, blackjackView, initialBlackjack, needsShoe, shuffledShoe, stepBlackjack } from './blackjack.ts';
import type { Action, BlackjackState } from './blackjack.ts';

import { parseRouletteBet, rouletteDurationMs, roulettePayout, rouletteSpinLeadMs, rouletteTableId } from './roulette.ts';
import type { RouletteBet, RoulettePhase } from './roulette.ts';

export const sessionSeconds = 43_200;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export class ApiError extends Error {
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
  readonly status: number;
  readonly code: string;
}

type Seat = { playerId: string; tableId: string; position: number; nickname: string; ready: number };
export type Change = { tableId: string; players: string[]; round?: Round; blackjack?: ReturnType<typeof stepBlackjack>['event'] };
type Wallet = { nickname: string; available: number; held: number; activeTableId: string | null };
type Escrow = 'held' | 'blackjack_held' | 'roulette_held';
type RouletteRound = {
  id: number; seq: number; phase: RoulettePhase; phase_started_at: number; phase_ends_at: number;
  spin_started_at: number | null; winning_number: number | null;
};
type LedgerKind = 'signup' | 'hold' | 'unready' | 'leave' | 'disconnect' | 'settlement';

export class Store {
  readonly db: DatabaseSync;
  private readonly draw: Parameters<typeof playRound>[2];

  constructor(filename: string, draw?: Parameters<typeof playRound>[2]) {
    this.draw = draw;
    this.db = new DatabaseSync(filename);
    this.db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    const migrations = new URL('../migrations/', import.meta.url);
    // SQLite requires foreign keys disabled while a referenced table is rebuilt.
    this.db.exec('PRAGMA foreign_keys = OFF');
    try {
      this.write(() => {
        this.db.exec('CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY) STRICT');
        for (const name of readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()) {
          if (this.db.prepare('SELECT 1 FROM migrations WHERE name = ?').get(name)) continue;
          this.db.exec(readFileSync(new URL(name, migrations), 'utf8'));
          this.db.prepare('INSERT INTO migrations VALUES (?)').run(name);
        }
        if (this.db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Migration broke a foreign key.');
      });
    } finally {
      this.db.exec('PRAGMA foreign_keys = ON');
    }
  }

  private write<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  auth(token: string | undefined): string | undefined {
    if (!token) return undefined;
    const row = this.db.prepare('SELECT player_id FROM sessions WHERE token_hash = ? AND expires_at > ?')
      .get(hash(token), Date.now());
    return row?.player_id as string | undefined;
  }

  signup(nickname: string) {
    return this.write(() => {
      const key = nickname.toLowerCase();
      if (this.db.prepare('SELECT 1 FROM players WHERE nickname_key = ?').get(key)) {
        throw new ApiError(409, 'NICKNAME_TAKEN', 'That nickname is taken.');
      }
      const id = randomUUID();
      const token = randomBytes(32).toString('hex');
      this.db.prepare('INSERT INTO players (id, nickname, nickname_key, available, held) VALUES (?, ?, ?, 0, 0)').run(id, nickname, key);
      this.chips(id, 'signup', 500, 0);
      this.db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(hash(token), id, Date.now() + sessionSeconds * 1000);
      return { token, wallet: this.wallet(id) };
    });
  }

  wallet(id: string): Wallet {
    return this.db.prepare(`
      SELECT nickname, available, held + blackjack_held + roulette_held AS held, table_id AS activeTableId
      FROM players LEFT JOIN seats ON player_id = players.id WHERE players.id = ?
    `).get(id) as Wallet;
  }

  private gameTable(id: string): GameTable {
    const table = this.db.prepare('SELECT * FROM game_tables WHERE id = ?').get(id);
    if (!table) throw new ApiError(404, 'NOT_FOUND', 'Table could not be found.');
    return table as GameTable;
  }

  private seats(tableId: string): Seat[] {
    return this.db.prepare(`
      SELECT player_id AS playerId, table_id AS tableId, position, nickname, ready
      FROM seats JOIN players ON players.id = player_id WHERE table_id = ? ORDER BY position
    `).all(tableId) as Seat[];
  }

  private latest(tableId?: string): Round | null {
    const row = tableId === undefined
      ? this.db.prepare('SELECT result FROM rounds ORDER BY sequence DESC LIMIT 1').get()
      : this.db.prepare('SELECT result FROM rounds WHERE table_id = ? ORDER BY sequence DESC LIMIT 1').get(tableId);
    return row ? JSON.parse(row.result as string) as Round : null;
  }

  table(id: string) {
    return {
      ...this.gameTable(id),
      seats: this.seats(id).map(({ nickname, ready, position }) => ({ nickname, ready: Boolean(ready), position })),
      latestRound: this.latest(id),
    };
  }

  tables() {
    return this.db.prepare('SELECT id FROM game_tables ORDER BY rowid').all().map(row => this.table(row.id as string));
  }

  display() {
    const leaderboard = this.db.prepare(`
      SELECT nickname, available + held + blackjack_held + roulette_held AS chips FROM players
      ORDER BY chips DESC, nickname_key, nickname LIMIT 10
    `).all();
    return { leaderboard, tables: this.tables(), latestRound: this.latest() };
  }

  private chips(playerId: string, kind: LedgerKind, available: number, held: number, tableId: string | null = null,
    roundId: string | null = null, escrow: Escrow = 'held', rouletteRoundId: number | null = null) {
    this.db.prepare(`UPDATE players SET available = available + ?, ${escrow} = ${escrow} + ? WHERE id = ?`)
      .run(available, held, playerId);
    this.db.prepare(`
      INSERT INTO chip_transactions (player_id, table_id, round_id, kind, available_delta, held_delta, created_at, roulette_round_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(playerId, tableId, roundId, kind, available, held, Date.now(), rouletteRoundId);
  }

  join(playerId: string, tableId: string, recoverAt: number | null): Change | undefined {
    return this.write(() => {
      const table = this.gameTable(tableId);
      const active = this.wallet(playerId).activeTableId;
      if (active === tableId) return;
      if (active) throw new ApiError(409, 'ALREADY_SEATED', 'You already have a seat.');
      this.requireBetweenRounds(table);
      const occupied = new Set(this.seats(tableId).map(seat => seat.position));
      let position = 1;
      while (occupied.has(position)) position++;
      if (position > table.capacity) throw new ApiError(409, 'TABLE_FULL', 'Table is full.');
      this.db.prepare('INSERT INTO seats (player_id, table_id, position, recover_at) VALUES (?, ?, ?, ?)')
        .run(playerId, tableId, position, recoverAt);
      return { tableId, players: [playerId] };
    });
  }

  ready(playerId: string, tableId: string, ready: boolean, key: string): Change | undefined {
    return this.write(() => {
      const prior = this.db.prepare('SELECT table_id, ready FROM ready_requests WHERE player_id = ? AND key = ?')
        .get(playerId, key);
      if (prior) {
        if (prior.table_id !== tableId || prior.ready !== Number(ready)) {
          throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'Use a new key for a different ready request.');
        }
        return;
      }
      const table = this.gameTable(tableId);
      const seat = this.seats(tableId).find(seat => seat.playerId === playerId);
      if (!seat) throw new ApiError(409, 'NOT_SEATED', 'Join this table first.');
      this.requireBetweenRounds(table);
      if (ready && !seat.ready && this.wallet(playerId).available < table.stake) {
        throw new ApiError(409, 'INSUFFICIENT_CHIPS', 'You need more chips.');
      }
      this.db.prepare('INSERT INTO ready_requests VALUES (?, ?, ?, ?)').run(playerId, key, tableId, Number(ready));
      if (Boolean(seat.ready) === ready) return;
      const hold = ready ? table.stake : -table.stake;
      this.chips(playerId, ready ? 'hold' : 'unready', -hold, hold, tableId, null, table.game === 'blackjack' ? 'blackjack_held' : 'held');
      this.db.prepare('UPDATE seats SET ready = ? WHERE player_id = ?').run(Number(ready), playerId);
      return this.settleIfReady(table, [playerId]);
    });
  }

  leave(playerId: string, tableId: string): Change | undefined {
    return this.write(() => {
      const table = this.gameTable(tableId);
      const seat = this.seats(tableId).find(seat => seat.playerId === playerId);
      if (!seat) return;
      this.requireBetweenRounds(table);
      this.removeSeat(table, seat, 'leave');
      return this.settleIfReady(table, [playerId]);
    });
  }

  private removeSeat(table: GameTable, seat: Seat, kind: 'leave' | 'disconnect') {
    if (seat.ready) this.chips(seat.playerId, kind, table.stake, -table.stake, table.id, null, table.game === 'blackjack' ? 'blackjack_held' : 'held');
    this.db.prepare('DELETE FROM seats WHERE player_id = ?').run(seat.playerId);
  }

  private settleIfReady(table: GameTable, changed: string[]): Change {
    const seats = this.seats(table.id);
    if (seats.length < (table.game === 'blackjack' ? 1 : 2) || seats.some(seat => !seat.ready)) {
      return { tableId: table.id, players: changed };
    }
    if (table.game === 'blackjack') {
      const previous = this.blackjackGame(table.id);
      const freshShoe = needsShoe(previous, seats.length) ? shuffledShoe(randomInt) : undefined;
      const { state, event } = stepBlackjack(previous, {
        type: 'bet', wager: table.stake, players: seats, freshShoe,
      }, Date.now(), table.stake);
      this.saveBlackjack(table.id, state);
      return { tableId: table.id, players: changed, blackjack: event };
    }

    const round = playRound(table, seats, this.draw);
    this.db.prepare('INSERT INTO rounds (id, table_id, result, settled_at) VALUES (?, ?, ?, ?)')
      .run(round.id, table.id, JSON.stringify(round), Date.now());
    seats.forEach((seat, index) => {
      this.chips(seat.playerId, 'settlement', round.entries[index].payout, -table.stake, table.id, round.id);
    });
    this.db.prepare('UPDATE seats SET ready = 0 WHERE table_id = ?').run(table.id);
    return { tableId: table.id, players: [...new Set([...changed, ...seats.map(seat => seat.playerId)])], round };
  }

  private blackjackGame(tableId: string): BlackjackState {
    const row = this.db.prepare('SELECT state FROM blackjack_games WHERE table_id = ?').get(tableId);
    return row ? JSON.parse(row.state as string) as BlackjackState : initialBlackjack();
  }

  private blackjackActive(tableId: string) {
    return this.blackjackGame(tableId).phase !== 'BETTING';
  }

  private requireBetweenRounds(table: GameTable) {
    if (table.game === 'blackjack' && this.blackjackActive(table.id)) {
      throw new ApiError(409, 'ROUND_IN_PROGRESS', 'Wait for this hand to finish.');
    }
  }

  private saveBlackjack(tableId: string, state: BlackjackState) {
    this.db.prepare(`
      INSERT INTO blackjack_games VALUES (?, ?, ?)
      ON CONFLICT(table_id) DO UPDATE SET state = excluded.state, due_at = excluded.due_at
    `).run(tableId, JSON.stringify(state), state.dueAt);
  }

  blackjack(tableId: string, playerId?: string) {
    if (this.gameTable(tableId).game !== 'blackjack') throw new ApiError(404, 'NOT_FOUND', 'Blackjack table not found.');
    return blackjackView(this.blackjackGame(tableId), playerId ? this.wallet(playerId).available : 0, playerId, Date.now());
  }

  blackjackAction(playerId: string, tableId: string, roundId: string, seq: number, action: Action): Change {
    return this.write(() => {
      if (this.gameTable(tableId).game !== 'blackjack') throw new ApiError(404, 'NOT_FOUND', 'Blackjack table not found.');
      const previous = this.blackjackGame(tableId);
      if (String(previous.roundId) !== roundId || previous.seq !== seq) {
        throw new ApiError(409, 'STALE_TURN', 'The table advanced. Check the current turn.');
      }
      const hand = previous.hands[previous.activeHand];
      if (!hand || previous.players[hand.seat].playerId !== playerId) {
        throw new ApiError(409, 'ILLEGAL_ACTION', 'It is not your turn.');
      }
      let update: ReturnType<typeof stepBlackjack>;
      try {
        update = stepBlackjack(previous, { type: action }, Date.now(), this.wallet(playerId).available);
      } catch (error) {
        if (error instanceof BlackjackError) throw new ApiError(409, 'ILLEGAL_ACTION', error.message);
        throw error;
      }
      if (update.debit) this.chips(playerId, 'hold', -update.debit, update.debit, tableId, null, 'blackjack_held');
      this.saveBlackjack(tableId, update.state);
      return { tableId, players: update.debit ? [playerId] : [], blackjack: update.event };
    });
  }

  advanceBlackjackTables(now: number): Change[] {
    return this.write(() => {
      const due = this.db.prepare('SELECT table_id, state FROM blackjack_games WHERE due_at <= ?').all(now);
      return due.map(row => {
        const tableId = row.table_id as string;
        const { state, event } = stepBlackjack(JSON.parse(row.state as string), { type: 'tick' }, now, 0);
        this.saveBlackjack(tableId, state);
        if (state.phase !== 'SETTLEMENT') return { tableId, players: [], blackjack: event };
        const payouts = state.players.map((_, seat) => {
          const hands = state.hands.flatMap((hand, index) => hand.seat === seat ? [{ hand, result: state.results[index] }] : []);
          return {
            held: hands.reduce((sum, { hand }) => sum + hand.wager, 0),
            payout: hands.reduce((sum, { result }) => sum + result.payout, 0),
          };
        });
        const round: Round = {
          id: randomUUID(), tableName: this.gameTable(tableId).name, game: 'blackjack',
          entries: state.players.map(({ nickname }, seat) => ({ nickname, payout: payouts[seat].payout })),
          winners: state.players.filter((_, seat) => payouts[seat].payout > payouts[seat].held).map(({ nickname }) => nickname),
          refunded: state.results.every(result => result.outcome === 'push'),
        };
        this.db.prepare('INSERT INTO rounds (id, table_id, result, settled_at) VALUES (?, ?, ?, ?)')
          .run(round.id, tableId, JSON.stringify({ ...round, blackjack: blackjackView(state, 0) }), now);
        state.players.forEach(({ playerId }, seat) => {
          this.chips(playerId, 'settlement', payouts[seat].payout, -payouts[seat].held, tableId, round.id, 'blackjack_held');
        });
        this.db.prepare('UPDATE seats SET ready = 0 WHERE table_id = ?').run(tableId);
        return { tableId, players: state.players.map(player => player.playerId), round, blackjack: event };
      });
    });
  }

  private rouletteRound() {
    return this.db.prepare('SELECT * FROM roulette_rounds ORDER BY id DESC LIMIT 1').get() as RouletteRound | undefined;
  }

  rouletteSnapshot(now = Date.now()) {
    const round = this.rouletteRound();
    if (!round) throw new ApiError(503, 'ROULETTE_NOT_READY', 'Roulette is starting.');
    return {
      table_id: rouletteTableId, round_id: round.id, seq: round.seq, phase: round.phase,
      recent_numbers: this.db.prepare(
        "SELECT winning_number FROM roulette_rounds WHERE phase = 'result' ORDER BY id DESC LIMIT 10"
      ).all().map(row => Number(row.winning_number)),
      server_time_ms: now, phase_started_at_ms: round.phase_started_at, phase_ends_at_ms: round.phase_ends_at,
      ...(round.winning_number === null ? {} : {
        winning_number: round.winning_number,
        spin_started_at_ms: round.spin_started_at,
        spin_duration_ms: rouletteDurationMs.spinning,
      }),
    };
  }

  rouletteBets(playerId: string, roundId: number) {
    return this.db.prepare(`
      SELECT id, selection, wager, payout FROM roulette_bets WHERE player_id = ? AND round_id = ? ORDER BY id
    `).all(playerId, roundId).map(row => ({ ...row, selection: JSON.parse(row.selection as string) as RouletteBet }));
  }

  placeRouletteBet(playerId: string, roundId: number, input: unknown, wager: number, key: string, now = Date.now()) {
    const bet = parseRouletteBet(input);
    if (!bet || !Number.isSafeInteger(wager) || wager < 1 || wager > Math.floor(Number.MAX_SAFE_INTEGER / 36)) {
      throw new ApiError(400, 'INVALID_ROULETTE_BET', 'Choose a valid selection and a positive whole-chip wager.');
    }
    const selection = JSON.stringify(bet);
    return this.write(() => {
      const existing = this.db.prepare(`
        SELECT id, round_id, selection, wager FROM roulette_bets WHERE player_id = ? AND request_key = ?
      `).get(playerId, key);
      if (existing) {
        if (existing.round_id !== roundId || existing.selection !== selection || existing.wager !== wager) {
          throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'Use a new key for a different bet.');
        }
        return { id: Number(existing.id), replayed: true };
      }
      const round = this.rouletteRound();
      if (!round || round.id !== roundId || round.phase !== 'betting_open' || now >= round.phase_ends_at) {
        throw new ApiError(409, 'BETTING_CLOSED', 'Betting is closed for this round.');
      }
      const wallet = this.wallet(playerId);
      if (wallet.available < wager) throw new ApiError(409, 'INSUFFICIENT_CHIPS', 'You need more chips.');
      // Bound the largest potential return before accepting another wager.
      if (wallet.available + (wallet.held + wager) * 36 > Number.MAX_SAFE_INTEGER) {
        throw new ApiError(409, 'CHIP_LIMIT', 'This wager would exceed the wallet limit.');
      }
      const entry = this.db.prepare(`
        INSERT INTO roulette_bets (round_id, player_id, request_key, selection, wager) VALUES (?, ?, ?, ?, ?)
      `).run(roundId, playerId, key, selection, wager);
      this.chips(playerId, 'hold', -wager, wager, null, null, 'roulette_held', roundId);
      return { id: Number(entry.lastInsertRowid), replayed: false };
    });
  }

  advanceRoulette(now: number, draw: (max: number) => number = randomInt) {
    const current = this.rouletteRound();
    if (current && now < current.phase_ends_at) return;
    return this.write(() => {
      const current = this.rouletteRound();
      if (current && now < current.phase_ends_at) return;
      const players: string[] = [];
      if (!current || current.phase === 'result') {
        this.db.prepare(`
          INSERT INTO roulette_rounds (seq, phase, phase_started_at, phase_ends_at)
          VALUES (?, 'betting_open', ?, ?)
        `).run((current?.seq ?? 0) + 1, now, now + rouletteDurationMs.betting_open);
      } else if (current.phase === 'betting_open') {
        this.db.prepare(`
          UPDATE roulette_rounds SET phase = 'no_more_bets', seq = seq + 1, phase_started_at = ?, phase_ends_at = ?
          WHERE id = ?
        `).run(now, now + rouletteDurationMs.no_more_bets, current.id);
      } else if (current.phase === 'no_more_bets') {
        const winning = draw(37);
        const startsAt = now + rouletteSpinLeadMs;
        this.db.prepare(`
          UPDATE roulette_rounds SET phase = 'spinning', seq = seq + 1, phase_started_at = ?, phase_ends_at = ?,
          spin_started_at = ?, winning_number = ? WHERE id = ?
        `).run(now, startsAt + rouletteDurationMs.spinning, startsAt, winning, current.id);
      } else {
        this.settleRoulette(current, players);
        this.db.prepare(`
          UPDATE roulette_rounds SET phase = 'result', seq = seq + 1, phase_started_at = ?, phase_ends_at = ?
          WHERE id = ?
        `).run(now, now + rouletteDurationMs.result, current.id);
      }
      return { state: this.rouletteSnapshot(now), players };
    });
  }

  private settleRoulette(round: RouletteRound, players: string[]) {
    const bets = this.db.prepare(`
      SELECT id, player_id, selection, wager FROM roulette_bets WHERE round_id = ? AND payout IS NULL ORDER BY id
    `).all(round.id);
    const savePayout = this.db.prepare('UPDATE roulette_bets SET payout = ? WHERE id = ?');
    const totals = new Map<string, { wager: number; payout: number }>();
    for (const row of bets) {
      const player = row.player_id as string;
      const wager = row.wager as number;
      const payout = roulettePayout(JSON.parse(row.selection as string) as RouletteBet, wager, round.winning_number!);
      savePayout.run(payout, row.id);
      const total = totals.get(player) ?? { payout: 0, wager: 0 };
      total.payout += payout;
      total.wager += wager;
      totals.set(player, total);
    }
    for (const [player, { payout, wager }] of totals) {
      this.chips(player, 'settlement', payout, -wager, null, null, 'roulette_held', round.id);
      players.push(player);
    }
  }

  presence(playerId: string, recoverAt: number | null) {
    this.db.prepare('UPDATE seats SET recover_at = ? WHERE player_id = ?').run(recoverAt, playerId);
  }

  recoverAfterRestart(recoverAt: number) {
    this.db.prepare('UPDATE seats SET recover_at = ? WHERE recover_at IS NULL').run(recoverAt);
  }

  recover(now: number): Change[] {
    return this.write(() => {
      const due = this.db.prepare('SELECT DISTINCT table_id FROM seats WHERE recover_at <= ?').all(now);
      const isDue = this.db.prepare('SELECT 1 FROM seats WHERE player_id = ? AND recover_at <= ?');
      return due.flatMap(row => {
        const table = this.gameTable(row.table_id as string);
        if (this.blackjackActive(table.id)) return [];
        const expired = this.seats(table.id).filter(seat => isDue.get(seat.playerId, now));
        expired.forEach(seat => this.removeSeat(table, seat, 'disconnect'));
        return this.settleIfReady(table, expired.map(seat => seat.playerId));
      });
    });
  }
}
