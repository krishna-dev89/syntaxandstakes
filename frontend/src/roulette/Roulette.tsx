import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api';
import type { RouletteState, Wallet } from '../api';
import { useCommentator } from '../commentator';
import type { RouletteBet } from '../../../backend/src/roulette';
import { RouletteWheel } from './RouletteWheel';
import { pocketColor } from './wheel';
import './roulette.css';

type Snapshot = RouletteState & { seenAt: number; spinAt?: number };
type Cell = { bet: RouletteBet; label: string; hint: string; color?: string };

const values = [1, 5, 10, 25, 50] as const;
const numeric: Cell[] = Array.from({ length: 37 }, (_, n) => ({
  bet: { type: 'straight', numbers: [n] }, label: String(n), hint: '35:1', color: pocketColor(n),
}));
const groups: Cell[] = [1, 2, 3].map((index, i) => ({
  bet: { type: 'dozen', index }, label: ['1–12', '13–24', '25–36'][i], hint: '2:1',
}));
const columns: Cell[] = [1, 2, 3].map(index => ({
  bet: { type: 'column', index }, label: `Column ${index}`, hint: '2:1',
}));
const outside: Cell[] = [
  { bet: { type: 'low' }, label: '1–18', hint: '1:1' },
  { bet: { type: 'even' }, label: 'Even', hint: '1:1' },
  { bet: { type: 'red' }, label: 'Red', hint: '1:1', color: 'red' },
  { bet: { type: 'black' }, label: 'Black', hint: '1:1', color: 'black' },
  { bet: { type: 'odd' }, label: 'Odd', hint: '1:1' },
  { bet: { type: 'high' }, label: '19–36', hint: '1:1' },
];
const phaseLabels = { betting_open: 'Betting open', no_more_bets: 'No more bets', spinning: 'Wheel spinning', result: 'Round result' };
const identity = (bet: RouletteBet) => 'numbers' in bet ? `${bet.type}:${bet.numbers.join(',')}` : 'index' in bet ? `${bet.type}:${bet.index}` : bet.type;

function useRoulette(socket: Socket) {
  const [state, setState] = useState<Snapshot>();
  const [error, setError] = useState('');
  const requestId = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++requestId.current;
    try {
      const next = await api.roulette();
      if (request !== requestId.current) return;
      const seenAt = performance.now();
      setState(prev => {
        if (prev && prev.seq > next.seq) return prev;
        const spinAt = prev?.round_id === next.round_id && prev.spinAt !== undefined ? prev.spinAt
          : next.spin_started_at_ms === undefined ? undefined : seenAt + next.spin_started_at_ms - next.server_time_ms;
        return { ...next, seenAt, spinAt };
      });
      setError('');
    } catch (cause) {
      if (request === requestId.current) setError(errorMessage(cause));
    }
  }, []);

  useEffect(() => {
    const events = ['table_state', 'spin_started', 'spin_result', 'balance_update'];
    const receive = (message?: { table_id?: string }) => {
      if (message?.table_id === 'roulette') void refresh();
    };
    function connect() {
      setState(undefined);
      socket.emit('roulette:subscribe');
      void refresh();
    }
    events.forEach(event => socket.on(event, receive));
    socket.on('connect', connect);
    if (socket.connected) connect();
    else void refresh();
    return () => {
      requestId.current++;
      events.forEach(event => socket.off(event, receive));
      socket.off('connect', connect);
      if (socket.connected) socket.emit('roulette:unsubscribe');
    };
  }, [refresh, socket]);

  return { state, error, refresh };
}

function countdown(state: Snapshot | undefined) {
  if (!state) return 0;
  return Math.max(0, Math.ceil((state.phase_ends_at_ms - state.server_time_ms - (performance.now() - state.seenAt)) / 1000));
}

function usePhaseTimer(state?: Snapshot) {
  const [seconds, setSeconds] = useState(() => countdown(state));
  useEffect(() => {
    const update = () => setSeconds(countdown(state));
    update();
    const timer = window.setInterval(update, 100);
    return () => window.clearInterval(timer);
  }, [state]);
  return seconds;
}

export function Roulette({ socket, wallet, connected, refreshWallet, projector = false }: {
  socket: Socket;
  wallet?: Wallet;
  connected: boolean;
  refreshWallet: () => Promise<void>;
  projector?: boolean;
}) {
  const { state, error, refresh } = useRoulette(socket);
  const seconds = usePhaseTimer(state);
  const [denomination, setDenomination] = useState<number>(5);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const lock = useRef(false);
  const reacted = useRef<number | undefined>(undefined);
  const board = useRef<HTMLDivElement>(null);
  const payoutTarget = useRef<HTMLSpanElement>(null);
  const speak = useCommentator();
  const ready = !state?.closed && state?.phase === 'betting_open' && seconds > 0 && connected;
  const winning = state?.phase === 'result' ? state.winning_number : undefined;
  const totals = new Map<string, { wager: number; payout: number }>();
  for (const slip of (projector ? [] : state?.my_bets ?? [])) {
    const key = identity(slip.selection);
    const total = totals.get(key) ?? { wager: 0, payout: 0 };
    total.wager += slip.wager;
    total.payout += slip.payout ?? 0;
    totals.set(key, total);
  }
  const wager = [...totals.values()].reduce((total, cell) => total + cell.wager, 0);
  const payout = [...totals.values()].reduce((total, cell) => total + cell.payout, 0);
  const net = payout - wager;
  const finished = state?.phase === 'result' && (state.my_bets ?? []).every(bet => bet.payout !== null);
  const roundId = state?.round_id;

  useEffect(() => {
    if (!finished || !wager || roundId === undefined || reacted.current === roundId) return;
    reacted.current = roundId;
    if (net) speak(net > 0 ? 'rouletteWin' : 'rouletteLoss');
  }, [finished, net, roundId, speak, wager]);

  useLayoutEffect(() => {
    if (!finished || !wager || !board.current || !payoutTarget.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const target = payoutTarget.current.getBoundingClientRect();
    const animations: Animation[] = [];
    board.current.querySelectorAll<HTMLElement>('.rw-chip-flight').forEach(token => {
      const from = token.getBoundingClientRect();
      const x = target.left + (target.width - from.width) / 2 - from.left;
      const y = target.top + (target.height - from.height) / 2 - from.top;
      if (!token.animate) return;
      animations.push(token.animate([
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
        { transform: `translate(${x * .58}px, ${y * .58 - 16}px) scale(1.25)`, opacity: 1, offset: .55 },
        { transform: `translate(${x}px, ${y}px) scale(.6)`, opacity: 0 },
      ], { duration: 690, easing: 'cubic-bezier(.17,.67,.36,1)' }));
    });
    return () => animations.forEach(animation => animation.cancel());
  }, [finished, roundId, wager]);

  async function betOn(cell: Cell) {
    if (!wallet || !state || !ready || lock.current || wallet.available < denomination) return;
    lock.current = true;
    setPending(true);
    setNotice('');
    try {
      const key = [...crypto.getRandomValues(new Uint32Array(4))].map(word => word.toString(16).padStart(8, '0')).join('');
      await api.rouletteBet(state.round_id, cell.bet, denomination, key);
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      await Promise.all([refresh(), refreshWallet()]);
      lock.current = false;
      setPending(false);
    }
  }

  function betCell(cell: Cell) {
    const amount = totals.get(identity(cell.bet));
    const winner = winning !== undefined && cell.bet.type === 'straight' && cell.bet.numbers[0] === winning;
    const paid = Boolean(finished && amount?.payout);
    return <button key={identity(cell.bet)} className={`rw-bet-cell ${cell.color ?? ''}${winner ? ' winner' : ''}${paid ? ' paid' : ''}`}
      disabled={!ready || pending || !wallet || wallet.available < denomination} onClick={() => void betOn(cell)}
      title={`${cell.label} pays ${cell.hint}`} aria-label={`Bet on ${cell.label}, pays ${cell.hint}${amount ? `, ${amount.wager} chips wagered` : ''}`}>
      <span>{cell.label}</span>{amount && <span className="rw-chip-stack" data-paid={paid}>{amount.wager}
        {paid && <span className="rw-chip-flight" aria-hidden="true">{amount.payout}</span>}</span>}
    </button>;
  }

  const history = state?.recent_numbers ?? [];
  const spin = state?.phase === 'spinning' && state.winning_number !== undefined && state.spinAt !== undefined && state.spin_duration_ms
    ? { round: state.round_id, previous: history[0] ?? 0, winning: state.winning_number, starts: state.spinAt, duration: state.spin_duration_ms } : undefined;

  return <section className={`rw-page${projector ? ' rw-projector' : ''}`}>
    <div className="rw-heading">
      <div><p className="eyebrow">European roulette · Play chips</p><h1>The <em>Gold Wheel.</em></h1></div>
      <Link to={projector ? '/display' : '/display/roulette'}>{projector ? 'Leaderboard' : 'Spectator view'}</Link>
    </div>
    {error && <p className="notice" role="alert">{error} <button onClick={() => void refresh()}>Refresh</button></p>}
    <div className="rw-layout">
      <div className="rw-wheel-panel panel">
        <div className="rw-status">
          <span className={`rw-phase ${state?.phase ?? ''}`} role="status">{state ? state.closed ? 'Table closed' : phaseLabels[state.phase] : 'Loading table…'}</span>
          {!state?.closed && state?.phase === 'betting_open' && <span role="timer" aria-label="Seconds left to bet">{seconds}s</span>}
          {state && <span className="rw-round">Round {state.round_id}</span>}
        </div>
        <RouletteWheel spin={spin} settled={winning ?? history[0]} />
        {winning !== undefined && <p className="rw-winning" role="status">
          <span className={`rw-history-chip ${pocketColor(winning)}`}>{winning}</span> {pocketColor(winning)} wins
        </p>}
        <div className="rw-history">
          <h2>Last 10 numbers</h2>
          {history.length ? <ol aria-label="Last 10 numbers, newest first">{history.map((number, i) =>
            <li key={i} className={`rw-history-chip ${pocketColor(number)}`} title={`${number} ${pocketColor(number)}`}>{number}</li>)}</ol>
            : <p>Results appear after the first spin.</p>}
        </div>
      </div>
      <div className="rw-table-panel panel">
        <div className="rw-board-header">
          <h2>Betting board</h2>
          {!projector && <span className="rw-bet-total">Total bet <strong>{wager} chips</strong></span>}
        </div>
        {!projector && <><div className="rw-denominations" role="group" aria-label="Chip value">{values.map(value =>
          <button key={value} type="button" aria-pressed={denomination === value} onClick={() => setDenomination(value)}>{value}</button>)}</div>
          {!wallet && <p className="rw-hint"><Link to="/">Sign in</Link> to place a play-chip bet.</p>}
          {wallet && wallet.available < denomination && <p className="rw-hint">Choose a chip value you can cover.</p>}
        </>}
        <div className="rw-board" ref={board}>
          <div className="rw-numbers"><div className="rw-zero">{betCell(numeric[0])}</div>
            <div className="rw-number-grid">{numeric.slice(1).map(betCell)}</div>
          </div>
          <div className="rw-other-bets" role="group" aria-label="Dozens">{groups.map(betCell)}</div>
          <div className="rw-other-bets" role="group" aria-label="Columns">{columns.map(betCell)}</div>
          <div className="rw-other-bets" role="group" aria-label="Even-money bets">{outside.map(betCell)}</div>
        </div>
        <p className="rw-hint">Straight 35:1 · Dozens and columns 2:1 · Outside bets 1:1. Zero loses on outside bets.</p>
        {notice && <p className="notice" role="alert">{notice}</p>}
        <p className="rw-payout" role="status">
          <span ref={payoutTarget}>{finished && wager > 0 ? `${payout} chips returned${net > 0 ? ` · +${net} net` : net < 0 ? ` · −${Math.abs(net)} net` : ' · even'}` : ''}</span>
        </p>
      </div>
    </div>
  </section>;
}
