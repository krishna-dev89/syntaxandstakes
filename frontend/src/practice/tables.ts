import type { Table } from '../api';

export const practiceTables: Table[] = ([
  { id: 'emerald', name: 'The Emerald', game: 'high-card', capacity: 4 },
  { id: 'double-six', name: 'Double Six', game: 'dice-duel', capacity: 2 },
  { id: 'velvet', name: 'The Velvet', game: 'high-card', capacity: 4 },
  { id: 'golden-roll', name: 'Golden Roll', game: 'dice-duel', capacity: 2 },
  { id: 'blackjack', name: 'The Green Room', game: 'blackjack', capacity: 4 },
] satisfies Pick<Table, 'id' | 'name' | 'game' | 'capacity'>[])
  .map(table => ({ ...table, stake: table.game === 'blackjack' ? 50 : 25, seats: [], latestRound: null }));
