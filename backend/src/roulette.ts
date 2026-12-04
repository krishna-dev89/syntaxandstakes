export const rouletteTableId = 'roulette';
export const rouletteSpinLeadMs = 250;
export const rouletteDurationMs = {
  betting_open: 20_000,
  no_more_bets: 2000,
  spinning: 6300,
  result: 5000,
} as const;

export type RoulettePhase = keyof typeof rouletteDurationMs;
const insideOdds = { straight: 35, split: 17, street: 11, corner: 8 } as const;
type Inside = keyof typeof insideOdds;
type EvenMoney = 'red' | 'black' | 'odd' | 'even' | 'low' | 'high';
export type RouletteBet =
  | { type: Inside; numbers: number[] }
  | { type: 'dozen' | 'column'; index: number }
  | { type: EvenMoney };

const insideSize = { straight: 1, split: 2, street: 3, corner: 4 } as const;
const red = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const evenMoney = new Set(['red', 'black', 'odd', 'even', 'low', 'high']);
const row = (n: number) => Math.floor((n - 1) / 3);

function validInside(type: Inside, picks: number[]) {
  if (picks.length !== insideSize[type] || new Set(picks).size !== picks.length) return false;
  const [a, b, c, d] = picks;
  if (type === 'straight') return true;
  if (type === 'split') {
    return a === 0 ? b <= 3 : b - a === 3 || (b - a === 1 && row(a) === row(b));
  }
  if (type === 'street') {
    return a === 0 ? (b === 1 && c === 2) || (b === 2 && c === 3) : a % 3 === 1 && b === a + 1 && c === a + 2;
  }
  // The first four (0–3) share the standard 8:1 payout.
  return a === 0 ? b === 1 && c === 2 && d === 3
    : a % 3 !== 0 && b === a + 1 && c === a + 3 && d === a + 4;
}

export function parseRouletteBet(input: unknown): RouletteBet | null {
  if (typeof input !== 'object' || input === null || !('type' in input) || typeof input.type !== 'string') return null;

  if (Object.hasOwn(insideOdds, input.type)) {
    const type = input.type as Inside;
    if (!('numbers' in input) || !Array.isArray(input.numbers) || input.numbers.length !== insideSize[type]
      || !input.numbers.every(n => Number.isInteger(n) && n >= 0 && n <= 36)) return null;
    const numbers = [...input.numbers].sort((a, b) => a - b);
    return validInside(type, numbers) ? { type, numbers } : null;
  }
  if (input.type === 'dozen' || input.type === 'column') {
    if (!('index' in input) || typeof input.index !== 'number' || ![1, 2, 3].includes(input.index)) return null;
    return { type: input.type, index: input.index };
  }
  return evenMoney.has(input.type) ? { type: input.type as EvenMoney } : null;
}

// Gross return, including the stake. A loss returns zero.
export function roulettePayout(bet: RouletteBet, wager: number, winning: number): number {
  if ('numbers' in bet) return bet.numbers.includes(winning) ? (insideOdds[bet.type] + 1) * wager : 0;
  if (winning === 0) return 0;
  if ('index' in bet) {
    const group = bet.type === 'dozen' ? Math.floor((winning - 1) / 12) + 1 : (winning - 1) % 3 + 1;
    return bet.index === group ? 3 * wager : 0;
  }
  switch (bet.type) {
    case 'red': return red.has(winning) ? 2 * wager : 0;
    case 'black': return red.has(winning) ? 0 : 2 * wager;
    case 'odd': return winning % 2 === 1 ? 2 * wager : 0;
    case 'even': return winning % 2 === 0 ? 2 * wager : 0;
    case 'low': return winning <= 18 ? 2 * wager : 0;
    case 'high': return winning >= 19 ? 2 * wager : 0;
  }
}
