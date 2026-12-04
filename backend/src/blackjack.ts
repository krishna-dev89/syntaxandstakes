const ranks = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'] as const;
const suits = ['♠', '♥', '♦', '♣'] as const;
export type Card = { rank: typeof ranks[number]; suit: typeof suits[number] };
export const actions = ['hit', 'stand', 'double', 'split'] as const;
export type Action = typeof actions[number];
type Phase = 'BETTING' | 'DEALING' | 'PLAYER_TURNS' | 'DEALER_TURN' | 'SETTLEMENT';
type Hand = { cards: Card[]; wager: number; done: boolean; seat: number; split: boolean };
type Result = { outcome: 'blackjack' | 'win' | 'push' | 'loss' | 'bust'; payout: number };
type Event =
  | { type: 'table_state' | 'turn_started' | 'round_result' }
  | { type: 'card_dealt'; target: 'player' | 'dealer'; hand: number | null; card: Card | null; reveal?: true };

export type BlackjackState = {
  phase: Phase;
  seq: number;
  roundId: number;
  shoe: Card[];
  cursor: number;
  dealer: Card[];
  dealerRevealed: boolean;
  hands: Hand[];
  players: { playerId: string; nickname: string; position: number }[];
  activeHand: number;
  dueAt: number | null;
  pending: 'double' | 'split-first' | 'split-second' | 'activate-split' | 'after-hit' | 'after-double' | 'end-players' | null;
  results: Result[];
};
type Command =
  | { type: 'bet'; wager: number; players?: BlackjackState['players']; freshShoe?: Card[] }
  | { type: 'tick' }
  | { type: Action };

export const dealMs = 600;
export const dealerPauseMs = 900;
export const turnMs = 15_000;
const shoeSize = 312;
const reshuffleAt = Math.ceil(shoeSize * .75);

export class BlackjackError extends Error {}

export function shuffledShoe(draw: (max: number) => number): Card[] {
  const deck = suits.flatMap(suit => ranks.map(rank => ({ rank, suit })));
  const shoe = Array.from({ length: 6 }, () => deck).flat();
  for (let i = shoe.length - 1; i > 0; i--) {
    const j = draw(i + 1);
    [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
  }
  return shoe;
}

export function needsShoe(state: BlackjackState, seats = 1) {
  if (state.shoe.length !== shoeSize || state.cursor >= reshuffleAt) return true;
  // Even if every seat splits, each hand before its last card is worth at most 21.
  // Replace an unusually low-valued tail if that bound cannot rule out exhaustion.
  const hands = seats * 2 + 1;
  const minimum = state.shoe.slice(state.cursor)
    .map(({ rank }) => rank === 'A' ? 1 : Math.min(ranks.indexOf(rank) + 2, 10))
    .sort((a, b) => a - b)
    .slice(0, -hands)
    .reduce((sum, value) => sum + value, 0);
  return minimum <= hands * 21;
}

export function initialBlackjack(): BlackjackState {
  return {
    phase: 'BETTING', seq: 0, roundId: 0, shoe: [], cursor: 0, dealer: [],
    dealerRevealed: false, hands: [], players: [], activeHand: 0, dueAt: null, pending: null, results: [],
  };
}

export function handTotal(cards: Card[]): number {
  let score = 0;
  let aces = 0;
  for (const { rank } of cards) {
    if (rank === 'A') aces++;
    score += rank === 'A' ? 11 : Math.min(ranks.indexOf(rank) + 2, 10);
  }
  while (score > 21 && aces > 0) {
    score -= 10;
    aces--;
  }
  return score;
}

const natural = (cards: Card[]) => cards.length === 2 && handTotal(cards) === 21;

export function legalActions(state: BlackjackState, available: number, hand: number): Action[] {
  if (state.phase !== 'PLAYER_TURNS' || state.pending || hand !== state.activeHand) return [];
  const current = state.hands[hand];
  if (!current || current.done) return [];
  const actions: Action[] = ['hit', 'stand'];
  if (current.cards.length === 2 && available >= current.wager) {
    actions.push('double');
    if (!current.split && current.cards[0].rank === current.cards[1].rank) actions.push('split');
  }
  return actions;
}

function handScore(cards: Card[]) {
  const hard = cards.reduce((score, { rank }) => score + (rank === 'A' ? 1 : Math.min(ranks.indexOf(rank) + 2, 10)), 0);
  const best = handTotal(cards);
  return { hard, best, soft: best !== hard };
}

export function blackjackView(state: BlackjackState, available: number, playerId?: string, serverNow = 0) {
  const dealerCards = state.dealer.map((card, i) => i === 1 && !state.dealerRevealed ? null : card);
  const active = state.phase === 'PLAYER_TURNS' && !state.pending ? state.hands[state.activeHand] : undefined;
  const players = state.players.map(({ nickname, position, playerId: owner }, seat) => ({
    nickname, position,
    hands: state.hands.flatMap((hand, index) => {
      if (hand.seat !== seat) return [];
      const result = state.results[index];
      return [{
        id: `${seat}:${state.hands.slice(0, index).filter(entry => entry.seat === seat).length}`,
        cards: hand.cards, stake: hand.wager, total: handScore(hand.cards),
        blackjack: !hand.split && natural(hand.cards),
        legal_actions: owner === playerId && serverNow < (state.dueAt ?? 0) ? legalActions(state, available, index) : [],
        result: result ? { ...result, net: result.payout - hand.wager } : null,
      }];
    }),
  }));
  const turn = active && state.dueAt !== null ? {
    position: state.players[active.seat].position,
    hand: state.hands.slice(0, state.activeHand).filter(hand => hand.seat === active.seat).length,
    deadline: state.dueAt,
  } : null;
  return {
    phase: state.phase, seq: state.seq, version: state.seq, roundId: state.roundId, id: String(state.roundId),
    dealer: { cards: dealerCards, total: handScore(dealerCards.filter(card => card !== null)) },
    players, turn, serverNow, turnTime: turnMs, nextEventAt: state.dueAt,
    legal_actions: turn ? players.find(player => player.position === turn.position)?.hands[turn.hand].legal_actions ?? [] : [],
  };
}

export function stepBlackjack(previous: BlackjackState, command: Command, now: number, available: number) {
  const state = structuredClone(previous);
  let debit = 0;
  let credit = 0;
  let event: Event = { type: 'table_state' };
  const hand = () => state.hands[state.activeHand];

  function deal(target: 'player' | 'dealer', reveal?: true) {
    const card = reveal ? state.dealer[1] : state.shoe[state.cursor++];
    if (!card) throw new BlackjackError('The shoe is exhausted.');
    const index = target === 'player' ? state.activeHand : null;
    const cards = target === 'player' ? hand().cards : state.dealer;
    if (!reveal) cards.push(card);
    event = { type: 'card_dealt', target, hand: index, card: target === 'dealer' && cards.length === 2
      && !state.dealerRevealed ? null : card, ...(reveal ? { reveal } : {}) };
    state.dueAt = now + dealMs;
  }

  function playerTurn(index: number) {
    state.phase = 'PLAYER_TURNS';
    state.activeHand = index;
    state.dueAt = now + turnMs;
    event = { type: 'turn_started' };
  }

  function dealerTurn() {
    state.phase = 'DEALER_TURN';
    state.dueAt = now + dealerPauseMs;
  }

  function finishHand() {
    hand().done = true;
    const next = state.hands.findIndex((entry, index) => index > state.activeHand && !entry.done);
    if (next === -1) dealerTurn();
    else playerTurn(next);
  }

  if (command.type === 'bet') {
    if (state.phase !== 'BETTING' || !Number.isSafeInteger(command.wager) || command.wager < 2
        || command.wager > 100 || command.wager % 2 || command.wager > available || !command.players?.length
        || command.players.length > 4) {
      throw new BlackjackError('Bet 2–100 available chips in even amounts during betting.');
    }
    if (needsShoe(state, command.players.length)) {
      if (command.freshShoe?.length !== shoeSize) throw new BlackjackError('A fresh six-deck shoe is required.');
      state.shoe = command.freshShoe.slice();
      state.cursor = 0;
    }
    debit = command.wager;
    state.roundId++;
    state.phase = 'DEALING';
    state.players = command.players.map(({ playerId, nickname, position }) => ({ playerId, nickname, position }));
    state.hands = state.players.map((_, seat) => ({ cards: [], wager: debit, done: false, seat, split: false }));
    state.dealer = [];
    state.dealerRevealed = false;
    state.activeHand = 0;
    state.results = [];
    state.dueAt = now + dealMs;
  } else if (command.type === 'tick') {
    if (state.dueAt === null || now < state.dueAt) throw new BlackjackError('No step is due.');
    if (state.phase === 'DEALING') {
      const dealt = state.hands.reduce((total, hand) => total + hand.cards.length, state.dealer.length);
      const seats = state.players.length;
      if (dealt < 2 * (seats + 1)) {
        const seat = dealt % (seats + 1);
        if (seat < seats) state.activeHand = seat;
        deal(seat === seats ? 'dealer' : 'player');
      } else {
        const dealerBlackjack = natural(state.dealer);
        for (const entry of state.hands) entry.done = dealerBlackjack || natural(entry.cards);
        const first = state.hands.findIndex(entry => !entry.done);
        if (first !== -1) playerTurn(first);
        else {
          state.phase = 'PLAYER_TURNS';
          state.pending = 'end-players';
          state.dueAt = now + dealMs;
        }
      }
    } else if (state.phase === 'PLAYER_TURNS') {
      if (state.pending === 'double') {
        state.pending = 'after-double';
        deal('player');
      } else if (state.pending === 'split-first') {
        deal('player');
        state.pending = 'split-second';
      } else if (state.pending === 'split-second') {
        state.activeHand++;
        deal('player');
        state.pending = 'activate-split';
      } else if (state.pending === 'activate-split') {
        state.pending = null;
        const first = state.activeHand - 1;
        for (const entry of state.hands.slice(first, state.activeHand + 1)) {
          entry.done = entry.cards[0].rank === 'A' || handTotal(entry.cards) === 21;
        }
        const next = state.hands.findIndex((entry, index) => index >= first && !entry.done);
        if (next === -1) dealerTurn();
        else playerTurn(next);
      } else if (state.pending === 'end-players') {
        state.pending = null;
        dealerTurn();
      } else if (state.pending === 'after-hit') {
        state.pending = null;
        if (handTotal(hand().cards) >= 21) finishHand();
        else playerTurn(state.activeHand);
      } else {
        state.pending = null;
        finishHand();
      }
    } else if (state.phase === 'DEALER_TURN') {
      if (!state.dealerRevealed) {
        state.dealerRevealed = true;
        deal('dealer', true);
      } else {
        const dealerTotal = handTotal(state.dealer);
        const dealerBlackjack = natural(state.dealer);
        if (dealerTotal < 17) deal('dealer');
        else {
          state.results = state.hands.map(hand => {
            const total = handTotal(hand.cards);
            const blackjack = !hand.split && natural(hand.cards);
            if (total > 21) return { outcome: 'bust', payout: 0 };
            if (dealerBlackjack && !blackjack) return { outcome: 'loss', payout: 0 };
            if (blackjack && !dealerBlackjack) return { outcome: 'blackjack', payout: hand.wager * 2.5 };
            if (dealerTotal === total) return { outcome: 'push', payout: hand.wager };
            if (dealerTotal > 21 || total > dealerTotal) return { outcome: 'win', payout: hand.wager * 2 };
            return { outcome: 'loss', payout: 0 };
          });
          credit = state.results.reduce((sum, result) => sum + result.payout, 0);
          state.phase = 'SETTLEMENT';
          state.dueAt = now + dealMs;
          event = { type: 'round_result' };
        }
      }
    } else {
      state.phase = 'BETTING';
      state.dueAt = null;
    }
  } else {
    if (state.dueAt === null || now >= state.dueAt || !legalActions(state, available, state.activeHand).includes(command.type)) {
      throw new BlackjackError('That hand cannot take this action.');
    }
    if (command.type === 'stand') finishHand();
    else if (command.type === 'hit') {
      deal('player');
      state.pending = 'after-hit';
    } else {
      debit = hand().wager;
      if (command.type === 'double') {
        hand().wager += debit;
        state.pending = 'double';
      } else {
        const splitCard = hand().cards.pop()!;
        hand().split = true;
        state.hands.splice(state.activeHand + 1, 0, {
          cards: [splitCard], wager: debit, done: false, seat: hand().seat, split: true,
        });
        state.pending = 'split-first';
      }
      state.dueAt = now + dealMs;
    }
  }
  state.seq++;
  return { state, event: event as Event, debit, credit };
}
