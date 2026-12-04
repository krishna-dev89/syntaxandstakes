export type Game = 'high-card' | 'dice-duel' | 'blackjack';
export type GameTable = { id: string; name: string; game: Game; capacity: number; stake: number; closed?: number };
type Entry = { nickname: string; card?: { rank: string; suit: string }; dice?: number[]; payout: number };
export type Round = {
  id: string;
  tableName: string;
  game: Game;
  entries: Entry[];
  winners: string[];
  refunded: boolean;
};

const ranks = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const deck = ['♠', '♥', '♦', '♣'].flatMap(suit => ranks.map(rank => ({ rank, suit })));

export function settleTableRound(table: GameTable, players: { nickname: string }[], draw: (min: number, max: number) => number, id: string): Round {
  const remaining = [...deck];
  // Draw the shuffled deck's prefix by uniformly removing each dealt card.
  const entries: Entry[] = players.map(({ nickname }) => table.game === 'high-card'
    ? { nickname, card: remaining.splice(draw(0, remaining.length), 1)[0], payout: 0 }
    : { nickname, dice: [draw(1, 7), draw(1, 7)], payout: 0 });
  const scores = entries.map(entry => entry.card
    ? ranks.indexOf(entry.card.rank)
    : entry.dice!.reduce((sum, face) => sum + face, 0));
  const highScore = Math.max(...scores);
  const leaders = entries.filter((_, index) => scores[index] === highScore);
  const refunded = table.game === 'dice-duel' && leaders.length > 1;
  const pot = entries.length * table.stake;
  if (refunded) {
    for (const entry of entries) entry.payout = table.stake;
  } else {
    leaders.forEach((entry, index) => {
      entry.payout = Math.floor(pot / leaders.length) + Number(index < pot % leaders.length);
    });
  }
  return {
    id, tableName: table.name, game: table.game, entries, refunded,
    winners: refunded ? [] : leaders.map(entry => entry.nickname),
  };
}
