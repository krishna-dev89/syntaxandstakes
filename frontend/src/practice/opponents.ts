import { handTotal } from '../../../backend/src/blackjack';
import type { Action, Card } from '../../../backend/src/blackjack';
import type { RouletteBet } from '../../../backend/src/roulette';

export const players = [
  { playerId: 'human', nickname: 'You', position: 1 },
  { playerId: 'lark', nickname: 'Lark (CPU)', position: 2 },
  { playerId: 'rook', nickname: 'Rook (CPU)', position: 3 },
];

export function draw(max: number) {
  const limit = 2 ** 32 - (2 ** 32 % max);
  const sample = new Uint32Array(1);
  do crypto.getRandomValues(sample); while (sample[0] >= limit);
  return sample[0] % max;
}

function cardValue(card: Card) {
  return card.rank === 'A' ? 11 : ['J', 'Q', 'K'].includes(card.rank) ? 10 : Number(card.rank);
}

export function blackjackChoice(cards: Card[], upcard: Card, legal: Action[], cautious: boolean): Action {
  const total = handTotal(cards);
  const dealer = cardValue(upcard);
  const soft = cards.some(card => card.rank === 'A') &&
    total > cards.reduce((sum, card) => sum + (card.rank === 'A' ? 1 : cardValue(card)), 0);

  if (legal.includes('split') && (cards[0].rank === 'A' || cards[0].rank === '8'
    || !cautious && ['2', '3', '7'].includes(cards[0].rank) && dealer >= 2 && dealer <= 7)) return 'split';
  if (legal.includes('double') && !soft &&
    ((total === 11 && dealer < 11) || (total === 10 && dealer <= 9) || (!cautious && total === 9 && dealer >= 3 && dealer <= 6))) {
    return 'double';
  }
  if (soft) return total >= 19 || total === 18 && dealer <= 8 ? 'stand' : 'hit';
  if (total >= 17 || total >= 13 && dealer <= 6 || total === 12 && dealer >= 4 && dealer <= 6) return 'stand';
  return 'hit';
}

export function rouletteChoices(): RouletteBet[] {
  return [
    { type: draw(2) === 0 ? 'red' : 'black' },
    draw(3) === 0 ? { type: 'straight', numbers: [draw(37)] } : { type: 'dozen', index: draw(3) + 1 },
  ];
}

export function rouletteLabel(bet: RouletteBet) {
  if ('numbers' in bet) return bet.numbers.join(', ');
  if ('index' in bet) return `${bet.type} ${bet.index}`;
  return bet.type;
}
