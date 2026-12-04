import { useEffect, useState } from 'react';
import {
  blackjackView, initialBlackjack, legalActions, shuffledShoe, stepBlackjack, turnMs,
} from '../../../backend/src/blackjack';
import type { Action } from '../../../backend/src/blackjack';
import { BlackjackTable } from '../BlackjackTable';
import type { Table } from '../api';
import { blackjackChoice, draw, players } from './opponents';
import { recordPracticeScore } from './scores';

const stake = 50;
const table: Table = {
  id: 'practice-blackjack', game: 'blackjack', name: 'Practice Blackjack', stake, capacity: 3, latestRound: null,
  seats: players.map(({ nickname, position }) => ({ nickname, position, ready: false })),
};
const newBankrolls = () => players.map(() => 500);

export function PracticeBlackjack() {
  const [game, setGame] = useState(() => ({
    state: initialBlackjack(), balances: newBankrolls(), now: Date.now(), move: '',
  }));
  const { state, balances, now, move } = game;
  const view = blackjackView(state, balances[0], players[0].playerId, now);

  function advance(previous: typeof game, command: Parameters<typeof stepBlackjack>[1], time: number, seat: number) {
    const { state: next, debit } = stepBlackjack(previous.state, command, time, previous.balances[seat]);
    const balances = previous.balances.slice();
    if (command.type === 'bet') {
      next.players.forEach((player) => { balances[player.position - 1] -= debit; });
    } else {
      balances[seat] -= debit;
    }
    if (next.phase === 'SETTLEMENT' && previous.state.phase !== 'SETTLEMENT') {
      next.hands.forEach((hand, index) => { balances[next.players[hand.seat].position - 1] += next.results[index].payout; });
    }
    const move = command.type === 'bet' ? '' : command.type === 'tick' ? previous.move
      : `${players[seat].nickname} chose ${command.type}.`;
    return { state: next, balances, now: time, move };
  }

  useEffect(() => {
    if (state.dueAt === null) return;
    const dueAt = state.dueAt;
    const active = state.phase === 'PLAYER_TURNS' && !state.pending ? state.hands[state.activeHand] : undefined;
    const cpu = active ? state.players[active.seat].position - 1 : 0;
    const until = cpu > 0 ? dueAt - turnMs + 800 : dueAt;
    const timer = window.setTimeout(() => {
      setGame(previous => {
        if (previous.state !== state) return previous;
        const legal = legalActions(state, previous.balances[cpu], state.activeHand);
        const time = Math.max(Date.now(), until);
        const command = cpu > 0 && active && legal.length && time < dueAt
          ? { type: blackjackChoice(active.cards, state.dealer[0], legal, cpu === 1) }
          : { type: 'tick' } as const;
        return advance(previous, command, time, cpu);
      });
    }, Math.max(0, until - Date.now()));
    return () => window.clearTimeout(timer);
  }, [state]);

  useEffect(() => {
    if (state.phase === 'SETTLEMENT') recordPracticeScore('blackjack', balances[0]);
  }, [balances, state.phase]);

  function act(action: Action) {
    setGame(previous => {
      if (previous.state !== state || Date.now() >= (state.dueAt ?? 0) || !view.legal_actions.includes(action)) return previous;
      return advance(previous, { type: action }, Date.now(), 0);
    });
  }

  function deal() {
    const freshShoe = shuffledShoe(draw);
    setGame(previous => {
      if (previous.state.phase !== 'BETTING' || previous.balances[0] < stake) return previous;
      const balances = previous.balances.map((balance, seat) => seat > 0 && balance < stake ? 500 : balance);
      return advance({ ...previous, balances }, { type: 'bet', wager: stake, players, freshShoe }, Date.now(), 0);
    });
  }

  return <>
    <p>Lark plays conservatively. Rook doubles and splits more often. Both decide using their own hand and the dealer’s upcard.</p>
    <ul className="practice-bankrolls">{players.map(({ nickname }, seat) => <li key={nickname}>{nickname} <strong>{balances[seat]} chips</strong></li>)}</ul>
    <BlackjackTable table={table} game={view} controls={<div className="practice-controls">
      {state.phase === 'BETTING' && <button className="primary" onClick={deal} disabled={balances[0] < stake}>Deal for {stake} chips</button>}
      {view.legal_actions.map(action => <button className="primary" key={action} onClick={() => act(action)}>{action}</button>)}
      {state.phase === 'BETTING' && balances[0] < stake && <button onClick={() => setGame({ state: initialBlackjack(), balances: newBankrolls(), now: Date.now(), move: '' })}>Reset practice chips</button>}
      <p role="status">{move}</p>
    </div>} />
  </>;
}
