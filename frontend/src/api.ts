import type { RouletteBet, RoulettePhase } from '../../backend/src/roulette';

import type { Action, blackjackView } from '../../backend/src/blackjack';

export type BlackjackState = ReturnType<typeof blackjackView>;
export type BlackjackAction = Action;
export type Game = 'high-card' | 'dice-duel' | 'blackjack';
export type Wallet = { nickname: string; available: number; held: number; activeTableId: string | null };
export type Seat = { nickname: string; ready: boolean; position?: number };
export type Table = {
  id: string;
  name: string;
  game: Game;
  capacity: number;
  stake: number;
  seats: Seat[];
  latestRound: Round | null;
};
export type Round = {
  id: string;
  tableName: string;
  game: Game;
  entries: { nickname: string; card?: { rank: string; suit: string }; dice?: number[]; payout: number }[];
  winners: string[];
  refunded: boolean;
};
export type Display = {
  leaderboard: { nickname: string; chips: number }[];
  tables: Table[];
  latestRound: Round | null;
};

export type RouletteReceipt = { id: number; selection: RouletteBet; wager: number; payout: number | null };
export type RouletteState = {
  closed?: boolean;
  table_id: 'roulette';
  round_id: number;
  seq: number;
  phase: RoulettePhase;
  server_time_ms: number;
  phase_started_at_ms: number;
  phase_ends_at_ms: number;
  winning_number?: number;
  spin_started_at_ms?: number;
  spin_duration_ms?: number;
  recent_numbers: number[];
  my_bets: RouletteReceipt[];
};

export class ApiError extends Error {
  constructor(public code: string, public status: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, body?: object, key?: string): Promise<T> {
  const response = await fetch('/api' + path, {
    credentials: 'include',
    cache: 'no-store',
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : {
      'Content-Type': 'application/json',
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new ApiError(payload.code ?? 'REQUEST_FAILED', response.status, payload.message ?? 'Something went wrong. Try again.');
  }
  return response.status === 204 ? undefined as T : response.json();
}

const tablePath = (id: string) => '/tables/' + encodeURIComponent(id);

export const api = {
  signup: (nickname: string) => request<Wallet>('/signup', { nickname }),
  me: () => request<Wallet>('/me'),
  tables: () => request<Table[]>('/tables'),
  table: (id: string) => request<Table>(tablePath(id)),
  roulette: () => request<RouletteState>('/roulette'),
  rouletteBet: (roundId: number, bet: RouletteBet, wager: number, key: string) =>
    request<{ id: number; round_id: number }>('/roulette/bets', { round_id: roundId, bet, wager }, key),
  blackjack: (id: string) => request<BlackjackState | null>(tablePath(id) + '/blackjack'),
  playBlackjack: (id: string, game: BlackjackState, action: BlackjackAction) =>
    request<void>(tablePath(id) + '/blackjack', { roundId: game.id, version: game.version, action }, crypto.randomUUID()),
  display: () => request<Display>('/display'),
  join: (id: string) => request<void>(tablePath(id) + '/join', {}, crypto.randomUUID()),
  leave: (id: string) => request<void>(tablePath(id) + '/leave', {}, crypto.randomUUID()),
  ready: (id: string, ready: boolean, key: string) => request<void>(tablePath(id) + '/ready', { ready }, key),
};

export function errorMessage(error: unknown) {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'TABLE_FULL': return 'That seat just filled. Try another table.';
      case 'INSUFFICIENT_CHIPS': return 'You don’t have enough available chips for this round.';
      case 'ALREADY_SEATED': return 'Leave your current table before joining another.';
      case 'NICKNAME_TAKEN': return 'That nickname is taken. Try another one.';
    }
    return error.message;
  }
  return 'Couldn’t reach the game server. Try again.';
}
