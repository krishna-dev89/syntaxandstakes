import { randomInt } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Server } from 'socket.io';
import { parseRouletteBet, rouletteDurationMs, roulettePayout, rouletteSpinLeadMs } from '../../backend/src/roulette';
import type { RoulettePhase } from '../../backend/src/roulette';
import type { RouletteReceipt, Wallet } from '../src/api';

type Bet = RouletteReceipt & { player: string; key: string; round: number };

export function fixtureRoulette(io: Server, players: Map<string, Wallet>, sessionToken: (request: IncomingMessage) => string | undefined) {
  let phase: RoulettePhase = 'betting_open';
  let started = Date.now();
  let ends = started + rouletteDurationMs.betting_open;
  let spinStarts = 0;
  let round = 1;
  let seq = 1;
  let winning: number | undefined;
  let history: number[] = [];
  let bets: Bet[] = [];
  let nextId = 1;
  const snapshot = () => ({
    table_id: 'roulette', round_id: round, seq, phase, recent_numbers: history,
    server_time_ms: Date.now(), phase_started_at_ms: started, phase_ends_at_ms: ends,
    ...(winning === undefined ? {} : { winning_number: winning, spin_started_at_ms: spinStarts, spin_duration_ms: rouletteDurationMs.spinning }),
  });

  io.on('connection', socket => {
    socket.on('roulette:subscribe', () => {
      void socket.join('roulette:roulette');
      socket.emit('table_state', snapshot());
    });
    socket.on('roulette:unsubscribe', () => { void socket.leave('roulette:roulette'); });
  });

  const notifyWallet = (player: string) => {
    io.to('player:' + player).emit('wallet:updated');
    io.to('player:' + player).emit('balance_update', { table_id: 'roulette', round_id: round });
  };

  const timer = setInterval(() => {
    const now = Date.now();
    if (now < ends) return;
    const changed = new Set<string>();
    started = now;
    if (phase === 'betting_open') phase = 'no_more_bets';
    else if (phase === 'no_more_bets') {
      phase = 'spinning';
      winning = randomInt(37);
      spinStarts = now + rouletteSpinLeadMs;
    } else if (phase === 'spinning') {
      phase = 'result';
      history = [winning!, ...history].slice(0, 10);
      for (const bet of bets) {
        if (bet.round !== round) continue;
        const wallet = players.get(bet.player)!;
        bet.payout = roulettePayout(bet.selection, bet.wager, winning!);
        wallet.available += bet.payout;
        wallet.held -= bet.wager;
        changed.add(bet.player);
      }
    } else {
      phase = 'betting_open';
      round++;
      winning = undefined;
      bets = bets.filter(bet => bet.round >= round - 1);
    }
    ends = (phase === 'spinning' ? spinStarts : now) + rouletteDurationMs[phase];
    seq++;
    const event = phase === 'spinning' ? 'spin_started' : phase === 'result' ? 'spin_result' : 'table_state';
    io.to('roulette:roulette').emit(event, snapshot());
    changed.forEach(notifyWallet);
    if (changed.size) io.emit('leaderboard:updated');
  }, 60);
  timer.unref();

  return {
    close: () => clearInterval(timer),
    state(request: IncomingMessage) {
      const token = sessionToken(request);
      const my_bets = bets.filter(bet => bet.round === round && bet.player === token)
        .map(({ id, selection, wager, payout }) => ({ id, selection, wager, payout }));
      return { ...snapshot(), my_bets };
    },
    place(request: IncomingMessage, body: Record<string, unknown>) {
      const player = sessionToken(request);
      const wallet = player ? players.get(player) : undefined;
      if (!player || !wallet) return { status: 401, code: 'SESSION_EXPIRED', message: 'Sign in to play.' };
      const key = request.headers['idempotency-key'];
      const selection = parseRouletteBet(body.bet);
      const wager = body.wager;
      if (!selection || typeof wager !== 'number' || !Number.isSafeInteger(wager) || wager < 1
        || typeof key !== 'string' || !/^[!-~]{1,128}$/.test(key)) {
        return { status: 400, code: 'INVALID_ROULETTE_BET', message: 'Choose a valid bet.' };
      }
      const prior = bets.find(bet => bet.key === key && bet.player === player);
      if (prior) {
        if (prior.round !== body.round_id || prior.wager !== wager || JSON.stringify(prior.selection) !== JSON.stringify(selection)) {
          return { status: 409, code: 'IDEMPOTENCY_CONFLICT', message: 'Use a new key for a different bet.' };
        }
        return { status: 200, id: prior.id, round_id: prior.round };
      }
      if (phase !== 'betting_open' || round !== body.round_id || Date.now() >= ends) {
        return { status: 409, code: 'BETTING_CLOSED', message: 'Betting is closed for this round.' };
      }
      if (wallet.available < wager) return { status: 409, code: 'INSUFFICIENT_CHIPS', message: 'You need more chips.' };
      if (wallet.available + (wallet.held + wager) * 36 > Number.MAX_SAFE_INTEGER) {
        return { status: 409, code: 'CHIP_LIMIT', message: 'This wager would exceed the wallet limit.' };
      }
      const id = nextId++;
      bets.push({ id, player, key, round, wager, selection, payout: null });
      wallet.available -= wager;
      wallet.held += wager;
      notifyWallet(player);
      return { status: 201, id, round_id: round };
    },
  };
}
