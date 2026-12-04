import { randomInt, randomUUID } from 'node:crypto';
import { settleTableRound } from './table-round.ts';
import type { GameTable } from './table-round.ts';

export type { Game, GameTable, Round } from './table-round.ts';

export function playRound(table: GameTable, players: { nickname: string }[],
  draw: (min: number, max: number) => number = randomInt, id: string = randomUUID()) {
  return settleTableRound(table, players, draw, id);
}
