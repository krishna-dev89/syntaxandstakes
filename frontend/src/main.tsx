import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import { api, ApiError, errorMessage } from './api';
import type { Game, Round, Table, Wallet } from './api';
import { Commentator, useCommentator } from './commentator';
import { DealTable, useTableDeals } from './cards/DealTable';
import { PlayingCard } from './cards/PlayingCard';
import { TableRound } from './table-round/TableRound';
import { BlackjackTable } from './BlackjackTable';
import type { BlackjackAction, BlackjackState } from './api';
import { Interview } from './interview/Interview';
import { useInterviewRecord } from './interview/record';
import { Roulette } from './roulette/Roulette';
import { Feedback } from './feedback/Feedback';
import { RoastForm } from './roast/RoastForm';
import { Practice } from './practice/Practice';
import { practiceScores } from './practice/scores';
import { practiceTables } from './practice/tables';
import { Takeover } from './takeover/Takeover';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/dm-sans/latin-400.css';
import '@fontsource/dm-sans/latin-600.css';
import '@fontsource/dm-sans/latin-700.css';
import './styles.css';
import './venue.css';

const practiceOnly = import.meta.env.VITE_PRACTICE_ONLY === '1';
const socket = io({ autoConnect: false });
const events = ['connect', 'table:updated', 'wallet:updated', 'round:settled', 'leaderboard:updated'];
const format = new Intl.NumberFormat();
const gameName = { 'high-card': 'High Card', 'dice-duel': 'Dice Duel', blackjack: 'Blackjack' };

function useSnapshot<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<unknown>();
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    const version = ++generation.current;
    try {
      const result = await load();
      if (version !== generation.current) return;
      setData(result);
      setError(undefined);
    } catch (err) {
      if (version === generation.current) setError(err);
    }
  }, [load]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 40);
    };
    setData(undefined);
    setError(undefined);
    void refresh();
    events.forEach(event => socket.on(event, schedule));
    return () => {
      generation.current++;
      clearTimeout(timer);
      events.forEach(event => socket.off(event, schedule));
    };
  }, [refresh]);

  return { data, error, refresh };
}

function App() {
  const session = useSnapshot(api.me);
  const [connected, setConnected] = useState(socket.connected);
  const [expired, setExpired] = useState(false);
  const unauthenticated = session.error instanceof ApiError && session.error.status === 401;
  const wallet = unauthenticated ? undefined : session.data;
  const hadSession = useRef(false);

  useEffect(() => {
    if (wallet) hadSession.current = true;
    if (unauthenticated && hadSession.current) setExpired(true);
  }, [wallet, unauthenticated]);

  useEffect(() => {
    const online = () => setConnected(true);
    const offline = () => setConnected(false);
    socket.on('connect', online).on('disconnect', offline).connect();
    return () => { socket.off('connect', online).off('disconnect', offline).disconnect(); };
  }, []);

  function protectedPage(content: (player: Wallet) => ReactNode) {
    if (wallet) return content(wallet);
    if (unauthenticated) return <Navigate to="/" replace />;
    return <Status error={session.error} retry={session.refresh} />;
  }

  return <Routes>
    <Route path="/" element={wallet ? <Navigate to="/lobby" replace /> : !unauthenticated
      ? <Shell><Status error={session.error} retry={session.refresh} /><Link className="button primary" to="/practice">Practice with computer players</Link></Shell>
      : <Signup expired={expired} onSignup={async () => {
        setExpired(false);
        await session.refresh();
        socket.disconnect().connect();
      }} />} />
    <Route path="/lobby" element={protectedPage(player => <Lobby wallet={player} connected={connected} onWalletChange={session.refresh} />)} />
    <Route path="/tables/:id" element={protectedPage(player => <RoomRoute wallet={player} connected={connected} onWalletChange={session.refresh} />)} />
    <Route path="/roulette" element={<Shell wallet={wallet} connected={connected}>
      <Roulette socket={socket} wallet={wallet} connected={connected} refreshWallet={session.refresh} />
    </Shell>} />
    <Route path="/display/roulette" element={<div className="projector">
      <Roulette socket={socket} connected={connected} refreshWallet={session.refresh} projector />
    </div>} />
    <Route path="/practice/:game?" element={<Shell wallet={wallet}><Practice /></Shell>} />
    <Route path="/roast" element={<Shell wallet={wallet} connected={connected}><RoastForm /></Shell>} />
    <Route path="/feedback" element={<Shell wallet={wallet} connected={connected}><Feedback /></Shell>} />
    <Route path="/interview" element={<Interview />} />
    <Route path="/display" element={<Projector connected={connected} />} />
    <Route path="/display/blackjack" element={<BlackjackProjector connected={connected} />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>;
}

function PracticeSite() {
  return <Commentator>
    <Routes>
      <Route path="/lobby" element={<PracticeLobby />} />
      <Route path="/display" element={<Shell><PracticeLeaderboard /></Shell>} />
      <Route path="/practice/:game?" element={<Shell><Practice /></Shell>} />
      <Route path="/roulette" element={<Navigate to="/practice/roulette" replace />} />
      <Route path="/interview" element={<Interview />} />
      <Route path="/roast" element={<Shell><RoastForm /></Shell>} />
      <Route path="/feedback" element={<Shell><Feedback /></Shell>} />
      <Route path="*" element={<Navigate to="/lobby" replace />} />
    </Routes>
  </Commentator>;
}

function Brand() {
  return <span className="brand"><span className="brand-mark" aria-hidden="true">♠</span>
    <span>Syntax <span className="brand-and">&amp;</span> Stakes</span></span>;
}

function Signal({ connected }: { connected: boolean }) {
  return <span className={'signal' + (connected ? ' online' : '')}><span />{connected ? 'Live' : 'Reconnecting'}</span>;
}

function Shell({ children, wallet, connected }: { children: ReactNode; wallet?: Wallet; connected?: boolean }) {
  const home = practiceOnly || wallet ? '/lobby' : '/';
  return <>
    <header className="site-header">
      <div className="venue-banner"><span>College fest casino night</span><span>Play chips only</span></div>
      <nav className="wrap nav" aria-label="Main navigation">
        <Link to={home} className="brand-link"><Brand /></Link>
        <div className="nav-pages">
          <NavLink className="display-link" to={home} end>Lobby</NavLink>
          <NavLink className="display-link" to="/practice">Practice</NavLink>
          <NavLink className="display-link" to={practiceOnly ? "/practice/roulette" : "/roulette"}>Roulette</NavLink>
          <NavLink className="display-link" to="/interview">Interview</NavLink>
          <NavLink className="display-link" to="/display">{practiceOnly ? 'Leaderboard' : 'Projector'}</NavLink>
          <NavLink className="display-link" to="/roast">Roast My Form</NavLink>
          <NavLink className="display-link" to="/feedback">Feedback</NavLink>
        </div>
        {practiceOnly ? <div className="nav-end">
          <span className="signal"><span />Solo</span>
          <div className="wallet" aria-label="500 starting practice chips"><span className="chip" aria-hidden="true">◎</span><strong>500</strong><small>chips</small></div>
        </div> : <div className="nav-end">
          {connected !== undefined && <Signal connected={connected} />}
          {wallet ? <div className="wallet" aria-label={`${wallet.nickname}, ${wallet.available} available chips${wallet.held ? `, ${wallet.held} held` : ''}`}>
            <span className="chip" aria-hidden="true">◎</span><strong>{format.format(wallet.available)}</strong>
            {wallet.held > 0 ? <small>{wallet.held} held</small> : <small>chips</small>}
          </div> : <Link className="button primary nav-join" to="/#join-title">Join the night</Link>}
        </div>}
      </nav>
    </header>
    <main className="wrap">{children}</main>
    <footer className="wrap foot"><span>Syntax &amp; Stakes</span><span>Play chips only</span></footer>
  </>;
}

function Status({ error, retry }: { error?: unknown; retry: () => void }) {
  return <div className="wrap status">
    {error ? <><p role="alert">{errorMessage(error)}</p><button onClick={retry}>Try again</button></> : <p role="status">Loading…</p>}
  </div>;
}

function DealerPortrait() {
  return <figure className="dealer-portrait" data-mascot-art>
    <img src="/art/hootsworth.webp" width="1122" height="1402"
      alt="Hootsworth the owl in emerald velvet, seated behind a stack of play chips" />
    <figcaption><span>Hootsworth</span><small>Your dealer for the night</small></figcaption>
  </figure>;
}

function Signup({ onSignup, expired }: { onSignup: () => Promise<void>; expired: boolean }) {
  const [nickname, setNickname] = useState('');
  const nicknameField = useRef<HTMLInputElement>(null);
  const { hash } = useLocation();
  useEffect(() => {
    if (hash === '#join-title') nicknameField.current?.focus();
  }, [hash]);
  const speak = useCommentator();
  const approaches = useRef(0);
  const [buttonSpot, setButtonSpot] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await api.signup(nickname.trim());
      await onSignup();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return <Shell>
    <div className="signup-layout venue-hero">
      <DealerPortrait />
      <div className="entry-content">
        <section className="intro">
          <h1>Take a <em>seat.</em></h1>
          <p>Flip a card, roll the dice, and climb the leaderboard with play chips.</p>
        </section>
        <section className="panel signup-panel" aria-labelledby="join-title">
          <h2 id="join-title">Join the floor</h2>
          <p>Start with <strong>500 play chips</strong>.</p>
          {expired && <p className="notice" role="status">Your session expired. Choose an unused nickname to join again.</p>}
          <form onSubmit={submit}>
            <label htmlFor="nickname">Nickname</label>
            <input id="nickname" ref={nicknameField} autoComplete="nickname" value={nickname} onChange={event => setNickname(event.target.value)}
              placeholder="e.g. Ace" minLength={2} maxLength={18} required />
            {error && <p className="notice" role="alert">{error}</p>}
            <div className="runway">
              <button className={`primary runway-button spot-${buttonSpot}`} disabled={pending || nickname.trim().length < 2}
                onPointerEnter={event => {
                  if (event.pointerType !== 'mouse' || event.currentTarget.matches(':disabled, :focus-visible')
                    || approaches.current >= 4) return;
                  approaches.current++;
                  if (approaches.current <= 3) {
                    setButtonSpot(approaches.current);
                    speak('dodge');
                  } else {
                    speak('surrender');
                  }
                }}>{pending ? 'Joining…' : 'Enter lobby'}</button>
            </div>
          </form>
        </section>
      </div>
    </div>
  </Shell>;
}

type PlayerPage = { wallet: Wallet; connected: boolean; onWalletChange: () => Promise<void> };

function useAction(refresh: () => Promise<void>, refreshWallet: () => Promise<void>) {
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  async function run(action: () => Promise<unknown>) {
    if (busy.current) return false;
    busy.current = true;
    setPending(true);
    setMessage('');
    try {
      await action();
      return true;
    } catch (error) {
      setMessage(errorMessage(error));
      return false;
    } finally {
      await Promise.all([refresh(), refreshWallet()]);
      busy.current = false;
      setPending(false);
    }
  }
  return { run, pending, message };
}

function GameIcon({ game }: { game: Game }) {
  return <span className={'game-icon ' + game} aria-hidden="true">{game === 'dice-duel' ? '⚄' : game === 'blackjack' ? '♣' : '♠'}</span>;
}

function Lobby({ wallet, connected, onWalletChange }: PlayerPage) {
  const tables = useSnapshot(api.tables);
  const { wins } = useInterviewRecord();
  const action = useAction(tables.refresh, onWalletChange);
  const navigate = useNavigate();

  async function join(id: string) {
    if (await action.run(() => api.join(id))) navigate('/tables/' + id);
  }

  return <Shell wallet={wallet} connected={connected}>
    <LobbyFloor nickname={wallet.nickname} wins={wins} tables={tables.data} tableError={tables.error}
      retry={tables.refresh} message={action.message}
      renderSeat={(table, full) => wallet.activeTableId === table.id
        ? <Link className="button primary" to={'/tables/' + table.id}>Return to table</Link>
        : <button aria-label={`Join ${table.name}`} onClick={() => void join(table.id)}
            disabled={action.pending || full || Boolean(wallet.activeTableId)}>
          {full ? 'Table full' : wallet.activeTableId ? 'Already seated' : action.pending ? 'Please wait…' : 'Join table'}
        </button>} />
  </Shell>;
}

function PracticeLobby() {
  const { wins } = useInterviewRecord();
  return <Shell><LobbyFloor wins={wins} tables={practiceTables}
    renderSeat={table => <Link className="button" to={`/practice/${table.game}?table=${table.id}`}
      aria-label={`Join ${table.name}`}>Join table</Link>} /></Shell>;
}

function PracticeLeaderboard() {
  const scores = practiceScores();
  const games = Object.entries({ ...gameName, roulette: 'Roulette' })
    .filter(([game]) => scores[game] !== undefined)
    .sort(([first], [second]) => scores[second] - scores[first]);
  return <section className="practice">
    <Link className="back" to="/lobby">Lobby</Link>
    <h1>Practice <em>leaderboard</em></h1>
    <p>Your best chip balance after a completed round in each game, saved on this device.</p>
    {games.length ? <section className="panel standings" aria-label="Best practice balances">
      <ol>{games.map(([game, label], index) => <li key={game}><span className="rank">{index + 1}</span>
        <strong>{label}</strong><span className="score">{format.format(scores[game])} chips</span></li>)}</ol>
    </section> : <p>Play a round to record your first score.</p>}
  </section>;
}

function LobbyFloor({ nickname, wins, tables, tableError, retry, message, renderSeat }: {
  nickname?: string; wins: number; tables?: Table[]; tableError?: unknown; retry?: () => void; message?: string;
  renderSeat: (table: Table, full: boolean) => ReactNode;
}) {
  return <>
    <section className="lobby-hero venue-hero">
      <DealerPortrait />
      <div className="lobby-intro">
        <p className="eyebrow">Syntax &amp; Stakes</p>
        <h1>The house <em>is open.</em></h1>
        <p>{nickname ? `Welcome, ${nickname}. Pick a table, play a hand, and see where you land on the leaderboard.`
          : 'Welcome to the floor. Pick a table, play against two computer opponents, and beat your best score.'}</p>
        {wins > 0 && <span className="interview-reward"><span aria-hidden="true">★</span> Hootsworth · Employee of the Month</span>}
        <div className="lobby-hero-actions"><a className="button primary" href="#game-tables">Explore the tables</a>
          <Link className="button" to="/display">View leaderboard</Link></div>
      </div>
    </section>
    <div className="section-heading lobby-tables-heading" id="game-tables">
      <div><p className="eyebrow">Casino floor</p><h2>Game tables</h2></div>
      {tables && <span>{tables.filter(table => table.seats.length < table.capacity).length} tables with seats</span>}
    </div>
    {message && <p className="notice" role="alert">{message}</p>}
    {tableError || !tables ? retry && <Status error={tableError} retry={retry} /> :
      <div className="table-grid">{tables.map(table => {
        const full = table.seats.length >= table.capacity;
        return <article key={table.id} className="panel table-card">
          <div className="card-top"><GameIcon game={table.game} /><span className={'pill' + (full ? ' full' : '')}>{full ? 'Full' : 'Open'}</span></div>
          <div><p className="eyebrow">{gameName[table.game]}</p><h3>{table.name}</h3></div>
          <div className="table-meta"><span>{table.seats.length}/{table.capacity} seated</span><span>{table.stake} chips / round</span></div>
          {renderSeat(table, full)}
        </article>;
      })}<article className="panel table-card">
        <div className="card-top"><span className="game-icon rw-lobby-icon" aria-hidden="true">◎</span><span className="pill">Open table</span></div>
        <div><p className="eyebrow">European roulette</p><h3>The Gold Wheel</h3></div>
        <div className="table-meta"><span>Single zero</span><span>{practiceOnly ? '25 chips / spin' : 'From 1 chip'}</span></div>
        <Link className="button primary" to="/roulette">Play Roulette</Link>
      </article></div>}
    <aside className="venue-interview panel">
      <div><p className="eyebrow">Violet Vault</p><h2>Hootsworth has a job interview.</h2>
        <p>Help him talk his way past Clackwell.</p></div>
      <Link className="button" to="/interview">Enter the interview</Link>
    </aside>
  </>;
}

function RoomRoute(props: PlayerPage) {
  const { id = '' } = useParams();
  return <Room key={id} id={id} {...props} />;
}

function Room({ id, wallet, connected, onWalletChange }: PlayerPage & { id: string }) {
  const load = useCallback(() => api.table(id), [id]);
  const table = useSnapshot(load);
  const action = useAction(table.refresh, onWalletChange);
  const navigate = useNavigate();
  const item = table.data?.id === id ? table.data : undefined;
  const mySeat = item?.seats.find(seat => seat.nickname === wallet.nickname);

  if (item?.game === 'blackjack') {
    return <BlackjackRoom table={item} wallet={wallet} connected={connected} onWalletChange={onWalletChange} refreshTable={table.refresh} />;
  }

  return <Shell wallet={wallet} connected={connected}>
    <Link className="back" to="/lobby">Lobby</Link>
    {table.error || !item ? <Status error={table.error} retry={table.refresh} /> : <>
      <div className="room-heading"><GameIcon game={item.game} /><div><p className="eyebrow">{gameName[item.game]}</p><h1>{item.name}</h1></div></div>
      <div className="room-grid">
        <section className="panel room-panel">
          <div className="section-heading"><h2>Seats</h2><span>{item.seats.length}/{item.capacity} seated</span></div>
          <ol className="seats">{Array.from({ length: item.capacity }, (_, i) => {
            const seat = item.seats[i];
            return <li key={i}><span className="seat-number">{i + 1}</span>
              <strong>{seat ? seat.nickname : 'Open seat'}</strong>
              {seat?.nickname === wallet.nickname && <span className="you">You</span>}
              <span className={'seat-state' + (seat?.ready ? ' ready' : '')}>{seat ? seat.ready ? 'Ready' : 'Waiting' : 'Open'}</span>
            </li>;
          })}</ol>
          {action.message && <p className="notice" role="alert">{action.message}</p>}
          <div className="room-actions">
            {mySeat ? <>
              <button className="primary" disabled={action.pending} onClick={() => void action.run(() => api.ready(id, !mySeat.ready, crypto.randomUUID()))}>
                {mySeat.ready ? 'Unready' : 'Ready up'}
              </button>
              <button disabled={action.pending} onClick={async () => {
                if (await action.run(() => api.leave(id))) navigate('/lobby');
              }}>Leave table</button>
            </> : <button className="primary" disabled={action.pending || item.seats.length >= item.capacity || Boolean(wallet.activeTableId)}
              onClick={() => void action.run(() => api.join(id))}>
              {item.seats.length >= item.capacity ? 'Table full' : wallet.activeTableId ? 'Already seated' : 'Join table'}
            </button>}
          </div>
        </section>
        <section className="panel room-panel">
          <h2>How to play</h2>
          <p>Stake {item.stake} play chips when you ready up. A round starts when at least two players are seated and everyone is ready.</p>
          <p>{item.game === 'high-card' ? 'Each player gets one card. The highest rank wins. Tied players split the pot.' :
            'Each player rolls two dice. The highest total wins. If you tie, both stakes are returned.'}</p>
        </section>
      </div>
      <section className="panel room-panel latest"><h2>Latest round</h2>
        <TableRound round={item.latestRound} summary={item.latestRound && <RoundResult round={item.latestRound} showPieces={false} />} />
      </section>
    </>}
  </Shell>;
}

const blackjackMoves: BlackjackAction[] = ['hit', 'stand', 'double', 'split'];

const blackjackEvents = ['table_state', 'turn_started', 'round_result', 'card_dealt'];

function useBlackjackSnapshot(tableId: string) {
  const load = useCallback(() => api.blackjack(tableId), [tableId]);
  const snapshot = useSnapshot(load);
  const [live, setLive] = useState<BlackjackState>();
  useEffect(() => {
    const subscribe = () => socket.emit('blackjack:subscribe', tableId);
    const receive = (update: BlackjackState & { tableId: string }) => {
      if (update.tableId !== tableId || typeof update.seq !== 'number') return;
      setLive(previous => !previous || update.seq >= previous.seq ? update : previous);
    };
    const disconnect = () => setLive(undefined);
    blackjackEvents.forEach(event => socket.on(event, receive));
    socket.on('connect', subscribe).on('disconnect', disconnect);
    if (socket.connected) subscribe();
    return () => {
      blackjackEvents.forEach(event => socket.off(event, receive));
      socket.off('connect', subscribe).off('disconnect', disconnect);
      if (socket.connected) socket.emit('blackjack:unsubscribe');
    };
  }, [tableId]);

  const saved = snapshot.data;
  const data = live && (!saved || live.seq > saved.seq || (live.seq === saved.seq && live.serverNow >= saved.serverNow)) ? live : saved;
  return { ...snapshot, data, error: data ? undefined : snapshot.error };
}

function BlackjackRoom({ table, wallet, connected, onWalletChange, refreshTable }:
  PlayerPage & { table: Table; refreshTable: () => Promise<void> }) {
  const snapshot = useBlackjackSnapshot(table.id);
  const action = useAction(async () => { await Promise.all([snapshot.refresh(), refreshTable()]); }, onWalletChange);
  const game = snapshot.data ?? null;
  const active = game !== null && game.phase !== 'BETTING';
  const seat = table.seats.find(item => item.nickname === wallet.nickname);
  const turnPlayer = game?.players.find(player => player.position === game.turn?.position);
  const legal = game?.legal_actions ?? [];
  const turnStatus = turnPlayer?.nickname === wallet.nickname ? 'Your turn'
    : turnPlayer ? `${turnPlayer.nickname}’s turn` : game?.phase === 'DEALER_TURN' ? 'Dealer’s turn'
      : game?.phase === 'DEALING' ? 'Dealing cards…' : game?.phase === 'SETTLEMENT' ? 'Paying out…'
        : active ? 'Playing hand…' : 'Waiting for bets';

  return <Shell wallet={wallet} connected={connected}>
    <Link className="back" to="/lobby">Lobby</Link>
    <div className="room-heading"><GameIcon game="blackjack" /><div><p className="eyebrow">Blackjack</p><h1>{table.name}</h1></div></div>
    {snapshot.error || snapshot.data === undefined ? <Status error={snapshot.error} retry={snapshot.refresh} /> :
      <BlackjackTable table={table} game={game} controls={<div className="bj-controls">
        <div className="bj-control-status"><strong role="status">{turnStatus}</strong><span>{table.stake} play chips / hand</span></div>
        <div className="bj-action-bar" role="group" aria-label="Blackjack actions">
          {blackjackMoves.map(move => <button key={move} className={move === 'hit' ? 'primary' : ''}
            disabled={action.pending || !legal.includes(move)}
            onClick={() => { if (game) void action.run(() => api.playBlackjack(table.id, game, move)); }}>
            {move[0].toUpperCase() + move.slice(1)}
          </button>)}
        </div>
        {!active && <div className="bj-lobby-actions">
          {seat ? <>
            <button className="primary" disabled={action.pending} onClick={() => void action.run(() => api.ready(table.id, !seat.ready, crypto.randomUUID()))}>
              {seat.ready ? 'Unready' : `Bet ${table.stake} & ready`}
            </button>
            <button disabled={action.pending} onClick={() => void action.run(() => api.leave(table.id))}>Leave table</button>
          </> : <button className="primary" disabled={action.pending || !!wallet.activeTableId || table.seats.length >= table.capacity}
            onClick={() => void action.run(() => api.join(table.id))}>Join table</button>}
        </div>}
        {action.message && <p className="notice" role="alert">{action.message}</p>}
        <p className="bj-rules">Dealer stands on soft 17. Blackjack pays 3:2. Split matching ranks once.</p>
      </div>} />}
  </Shell>;
}

function BlackjackProjector({ connected }: { connected: boolean }) {
  const loadTable = useCallback(() => api.table('blackjack'), []);
  const table = useSnapshot(loadTable);
  const game = useBlackjackSnapshot('blackjack');
  return <div className="projector bj-projector">
    <header className="projection-header">
      <Link to="/display" className="brand-link"><Brand /></Link>
      <Signal connected={connected} /><Link to="/display">Leaderboard</Link>
    </header>
    <main>
      <div className="projection-title"><p className="eyebrow">Blackjack · Play chips only</p><h1>The Green <em>Room.</em></h1></div>
      {table.data && game.data !== undefined && !table.error && !game.error
        ? <BlackjackTable table={table.data} game={game.data} />
        : <Status error={table.error || game.error} retry={() => { void table.refresh(); void game.refresh(); }} />}
    </main>
  </div>;
}

const diceFaces = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

function RoundResult({ round, showPieces = true }: { round: Round; showPieces?: boolean }) {
  return <div className="round-result">
    <p className="result-heading">{round.game === 'blackjack' ? 'Blackjack round settled' : round.refunded ? 'Tie · stakes returned' : round.winners.length === 1
      ? `${round.winners[0]} wins` : `${round.winners.join(' and ')} split the pot`}</p>
    <ul className="results">{round.entries.map(entry => <li key={entry.nickname}>
      {showPieces && entry.card && <PlayingCard card={entry.card} faceUp />}
      {showPieces && entry.dice && <span className="dice-roll" aria-label={`Rolled ${entry.dice.join(' and ')}`}>
        {entry.dice.map((face, i) => <span key={i} aria-hidden="true">{diceFaces[face - 1]}</span>)}
      </span>}
      <strong>{entry.nickname}</strong>
      {entry.payout > 0 && <span className="payout">{entry.payout} chips {round.refunded ? 'returned' : 'paid'}</span>}
    </li>)}</ul>
  </div>;
}

function Projector({ connected }: { connected: boolean }) {
  const display = useSnapshot(api.display);
  const deals = useTableDeals(socket);
  const latest = display.data?.latestRound;
  const dealtTable = display.data?.tables.find(table => table.id === deals.round?.tableId);
  return <div className="projector"><header className="projection-header">
    <Link to="/" className="brand-link"><Brand /></Link><Signal connected={connected} /><Link to="/display/blackjack">Watch Blackjack</Link><Link to="/display/roulette">Watch Roulette</Link>
  </header><main>
    <div className="projection-title"><p className="eyebrow">Casino night · Play chips only</p><h1>On the <em>floor.</em></h1></div>
    {display.error || !display.data ? <Status error={display.error} retry={display.refresh} /> : <div className="projection-grid">
      <section className="panel standings"><div className="section-heading"><h2>Leaderboard</h2><span>Play chips</span></div>
        {display.data.leaderboard.length ? <ol aria-label="Top chip holders">{display.data.leaderboard.map((player, index) =>
          <li key={player.nickname}><span className="rank">{index + 1}</span><strong>{player.nickname}</strong>
            <span className="score">{format.format(player.chips)}</span></li>)}</ol> : <p>Players will appear after signup.</p>}
      </section>
      <div className="projection-side">
        <section className="panel"><h2>Table availability</h2><ul className="availability">{display.data.tables.map(table =>
          <li key={table.id}><GameIcon game={table.game} /><strong>{table.name}</strong><span>{table.seats.length}/{table.capacity} seated</span>
            <span className={'pill' + (table.seats.length >= table.capacity ? ' full' : '')}>{table.seats.length >= table.capacity ? 'Full' : 'Open'}</span></li>)}</ul></section>
        <section className="panel" aria-live="polite"><h2>Latest result</h2>
          {deals.busy ? <><p>{dealtTable?.name ?? 'High Card'} · Dealing cards…</p>
            <DealTable queue={deals} seats={Array.from({ length: dealtTable?.capacity ?? 4 },
              (_, index) => dealtTable?.seats[index]?.nickname)} /></>
            : latest ? <><p>{latest.tableName} · {gameName[latest.game]}</p>
              <RoundResult key={latest.id} round={latest} /></>
            : <p>Waiting for the first round.</p>}
        </section>
      </div>
    </div>}
  </main></div>;
}

createRoot(document.getElementById('root')!).render(<BrowserRouter>
  {practiceOnly ? <PracticeSite /> : <Takeover>{rescued => <Commentator rescued={rescued}><App /></Commentator>}</Takeover>}
</BrowserRouter>);
