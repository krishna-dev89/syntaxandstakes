import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { settleTableRound } from '../../../backend/src/table-round';
import { roulettePayout } from '../../../backend/src/roulette';
import type { RouletteBet } from '../../../backend/src/roulette';
import type { Round } from '../api';
import { RouletteWheel } from '../roulette/RouletteWheel';
import type { RouletteSpin } from '../roulette/RouletteWheel';
import { pocketColor } from '../roulette/wheel';
import { TableRound } from '../table-round/TableRound';
import { PracticeBlackjack } from './PracticeBlackjack';
import { draw, players, rouletteChoices, rouletteLabel } from './opponents';
import { recordPracticeScore } from './scores';
import { practiceTables } from './tables';
import './practice.css';

const games = {
  'high-card': 'High Card',
  'dice-duel': 'Dice Duel',
  blackjack: 'Blackjack',
  roulette: 'Roulette',
} as const;
const stake = 25;
const startingBalance = 500;

export function Practice() {
  const { game } = useParams();
  const [params] = useSearchParams();
  if (!game || !Object.hasOwn(games, game)) return <section className="practice">
    <h1>Practice <em>tables</em></h1>
    <p>Play solo against Lark and Rook. Each table starts you with 500 practice chips.</p>
    <nav className="practice-links" aria-label="Practice games">
      {Object.entries(games).map(([id, name]) => <Link className="button" key={id} to={id}>{name}</Link>)}
      <Link className="button" to="/interview?panel=1">Interview panel</Link>
    </nav>
  </section>;
  const id = game as keyof typeof games;
  const table = practiceTables.find(table => table.id === params.get('table'));
  const title = table?.game === id ? table.name : games[id];
  return <section className="practice" key={`${id}:${title}`}>
    <Link className="back" to="/practice">Practice tables</Link>
    <h1>{title}</h1>
    {id === 'blackjack' ? <PracticeBlackjack /> : id === 'roulette' ? <PracticeRoulette /> : <PracticeDraw game={id} />}
  </section>;
}

function PracticeDraw({ game }: { game: 'high-card' | 'dice-duel' }) {
  const [balance, setBalance] = useState(startingBalance);
  const [round, setRound] = useState<Round | null>(null);

  function play() {
    const result = settleTableRound({ id: game, name: games[game], game, capacity: 3, stake }, players,
      (min, max) => min + draw(max - min), crypto.randomUUID());
    const nextBalance = balance - stake + result.entries[0].payout;
    setBalance(nextBalance);
    recordPracticeScore(game, nextBalance);
    setRound(result);
  }

  const button = balance < stake
    ? <button onClick={() => { setBalance(startingBalance); setRound(null); }}>Reset practice chips</button>
    : <button className="primary" onClick={play}>{game === 'high-card' ? 'Deal' : 'Roll'} for {stake} chips</button>;

  return <>
    <p>{game === 'high-card' ? 'Each seat draws a card from the same deck. Highest rank wins.' :
      'Each seat rolls two dice. Highest total wins, and a tie for first returns all stakes.'}</p>
    <p>At the table with Lark and Rook.</p>
    <div className="panel room-panel">
      {!round && <div className="practice-controls"><strong>{balance} chips</strong>{button}</div>}
      <TableRound round={round} summary={round && <>
        <p className="result-heading">{round.refunded ? 'Tie · stakes returned' : round.winners.length === 1
          ? `${round.winners[0] === 'You' ? 'You win' : round.winners[0] + ' wins'}`
          : `${round.winners.join(' and ')} split the pot`}</p>
        <div className="practice-controls"><strong>{balance} chips</strong>{button}</div>
      </>} />
    </div>
  </>;
}

type Wager = { bet: RouletteBet; amount: number; payout: number };
type Spin = { winning: number; wagers: Wager[]; afterBet: number[]; animation: RouletteSpin };
const spinMs = 3300;

function PracticeRoulette() {
  const [balances, setBalances] = useState(() => players.map(() => startingBalance));
  const [selection, setSelection] = useState('red');
  const [number, setNumber] = useState(0);
  const [spin, setSpin] = useState<Spin>();
  const [result, setResult] = useState<Spin>();

  useEffect(() => {
    if (!spin) return;
    const timer = window.setTimeout(() => {
      const nextBalances = spin.afterBet.map((balance, seat) => balance + spin.wagers[seat].payout);
      setBalances(nextBalances);
      recordPracticeScore('roulette', nextBalances[0]);
      setResult(spin);
      setSpin(undefined);
    }, Math.max(0, spin.animation.starts + spin.animation.duration - performance.now()));
    return () => window.clearTimeout(timer);
  }, [spin]);

  function start() {
    if (spin || balances[0] < stake) return;
    const selected: RouletteBet = selection === 'straight' ? { type: 'straight', numbers: [number] }
      : selection === 'black' ? { type: 'black' }
      : selection === 'even' ? { type: 'even' }
      : selection === 'odd' ? { type: 'odd' } : { type: 'red' };
    const bets = [selected, ...rouletteChoices()];
    const available = balances.map((balance, seat) => seat !== 0 && balance < stake ? startingBalance : balance);
    const winning = draw(37);
    const wagers = bets.map((bet, seat) => {
      const amount = seat === 1 ? 10 : stake;
      return { bet, amount, payout: roulettePayout(bet, amount, winning) };
    });
    const animation = { round: (result?.animation.round ?? 0) + 1, winning, previous: result?.winning ?? 0,
      starts: performance.now(), duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 200 : spinMs };
    const afterBet = available.map((balance, seat) => balance - wagers[seat].amount);
    setBalances(afterBet);
    setSpin({ winning, wagers, afterBet, animation });
  }

  return <>
    <p>Lark makes small color bets. Rook goes for dozens and single numbers. All three bets are locked before the wheel spins.</p>
    <div className="practice-roulette">
      <RouletteWheel spin={spin?.animation} settled={result?.winning} />
      <div className="panel room-panel">
        <div className="practice-controls">
          <label>Bet <select value={selection} disabled={!!spin} onChange={event => setSelection(event.target.value)}>
            <option value="red">Red</option><option value="black">Black</option>
            <option value="odd">Odd</option><option value="even">Even</option><option value="straight">Single number</option>
          </select></label>
          {selection === 'straight' && <label>Number <select value={number} disabled={!!spin} onChange={event => setNumber(Number(event.target.value))}>
            {Array.from({ length: 37 }, (_, value) => <option key={value}>{value}</option>)}
          </select></label>}
          <button className="primary" disabled={!!spin || balances[0] < stake} onClick={start}>Spin for {stake} chips</button>
          {!spin && balances[0] < stake && <button onClick={() => setBalances(players.map(() => startingBalance))}>Reset practice chips</button>}
        </div>
        <p role="status">{spin ? 'Wheel spinning…' : result ? `${result.winning} ${pocketColor(result.winning)}` : 'Place a bet to spin.'}</p>
        <ul className="practice-bankrolls">{players.map(({ nickname }, seat) => {
          const wager = (spin ?? result)?.wagers[seat];
          return <li key={nickname}><strong>{nickname}</strong><span>{balances[seat]} chips</span>
            {wager && <span>{wager.amount} on {rouletteLabel(wager.bet)}{!spin && ` · ${wager.payout} returned`}</span>}
          </li>;
        })}</ul>
      </div>
    </div>
  </>;
}
