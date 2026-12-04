import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { BlackjackState, Table } from './api';
import { CardHand } from './cards/CardHand';
import './blackjack.css';

const outcomeLabel = { win: 'WIN', blackjack: 'BLACKJACK', loss: 'LOSS', push: 'PUSH', bust: 'BUST' } as const;
type Hand = BlackjackState['players'][number]['hands'][number];
type HandTotal = Hand['total'];

function Score({ total }: { total: HandTotal }) {
  return <span className="bj-score" aria-label={total.soft ? `Hard ${total.hard}, soft ${total.best}` : `Total ${total.best}`}>
    {total.soft ? `${total.hard} / ${total.best}` : total.best}
  </span>;
}

function TurnRing({ turn, serverNow, duration }: { turn: NonNullable<BlackjackState['turn']>; serverNow: number; duration: number }) {
  const [remaining, setRemaining] = useState(Math.max(0, turn.deadline - serverNow));
  useEffect(() => {
    const start = performance.now();
    const tick = () => setRemaining(Math.max(0, turn.deadline - serverNow - (performance.now() - start)));
    tick();
    const timer = window.setInterval(tick, 100);
    return () => window.clearInterval(timer);
  }, [serverNow, turn.deadline]);
  const seconds = Math.ceil(remaining / 1000);
  return <span className="bj-timer" role="timer" aria-label={`${seconds} seconds remaining`}>
    <span className="bj-timer-sweep" aria-hidden="true" style={{ '--timer-angle': `${(1 - Math.min(1, remaining / duration)) * 360}deg` } as CSSProperties} />
    <strong aria-hidden="true">{seconds}</strong>
  </span>;
}

function renderCards(cards: BlackjackState['dealer']['cards'], id: string) {
  return cards.map((card, index) => ({ id: id + ':' + index, card: card ?? undefined, faceUp: card !== null }));
}

export function BlackjackTable({ table, game, controls }: { table: Table; game: BlackjackState | null; controls?: ReactNode }) {
  const felt = useRef<HTMLDivElement>(null);
  const liveRound = useRef<string | undefined>(undefined);
  const settled = game?.phase === 'SETTLEMENT' || game?.phase === 'BETTING';
  const roundId = game?.id;

  useLayoutEffect(() => {
    if (!roundId || !settled) {
      liveRound.current = roundId;
      return;
    }
    if (liveRound.current !== roundId) return;
    liveRound.current = undefined;
    const root = felt.current;
    if (!root || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const dealer = root.querySelector('[data-dealer-bank]');
    const animations: Animation[] = [];
    root.querySelectorAll<HTMLElement>('.bj-chip-sweep').forEach(chips => {
      const bet = chips.parentElement;
      const target = chips.dataset.direction === 'win' ? chips.closest('.bj-seat')?.querySelector('.bj-player-label') : dealer;
      if (!bet || !target || !chips.animate) return;
      const from = bet.getBoundingClientRect();
      const to = target.getBoundingClientRect();
      const x = to.left + to.width / 2 - from.left - from.width / 2;
      const y = to.top + to.height / 2 - from.top - from.height / 2;
      animations.push(chips.animate([
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
        { transform: `translate(${x * .55}px, ${y * .55 - 20}px) scale(1.16)`, opacity: 1, offset: .55 },
        { transform: `translate(${x}px, ${y}px) scale(.72)`, opacity: 0 },
      ], { duration: 570, easing: 'cubic-bezier(.22, .7, .35, 1)' }));
    });
    return () => animations.forEach(animation => animation.cancel());
  }, [roundId, settled]);

  const drawing = game?.phase === 'DEALER_TURN';
  const holeHidden = game?.dealer.cards.includes(null);
  const seats = Array.from({ length: table.capacity }, (_, index) => {
    const position = index + 1;
    const member = table.seats.find((seat, seatIndex) => (seat.position ?? seatIndex + 1) === position);
    const player = game?.players.find(item => item.position === position);
    const hands = player && (!settled || player.nickname === member?.nickname) ? player.hands : [];
    return { position, member, hands };
  });

  return <section className="bj-table-shell" aria-label="Blackjack table">
    <div className="bj-felt" ref={felt}>
      <div className="bj-dealer">
        <div className="bj-dealer-label"><span data-dealer-bank className="bj-bank" aria-hidden="true">◎</span><h2>Dealer</h2>
          {game && <Score total={game.dealer.total} />}
        </div>
        <CardHand label="Dealer hand" cards={game ? renderCards(game.dealer.cards, game.id + ':dealer') : []} />
        {drawing && <p className="bj-dealer-status" role="status">{holeHidden ? 'Dealer checks the hole card…' : 'Dealer plays to 17'}</p>}
      </div>
      <div className="bj-seats">
        {seats.map(({ position, member, hands }) => {
          const active = game?.turn?.position === position;
          return <section key={position} className={`bj-seat${active ? ' is-active' : ''}`} aria-label={`Seat ${position}${member ? ': ' + member.nickname : ''}`}>
            <div className="bj-player-label">
              <span className="bj-seat-number" aria-hidden="true">{position}</span>
              <strong>{member?.nickname ?? 'Open seat'}</strong>
              {active && <TurnRing turn={game.turn!} serverNow={game.serverNow} duration={game.turnTime} />}
            </div>
            {hands.length ? <div className="bj-hands">{hands.map((hand, index) => {
              const result = hand.result;
              const flight = result?.net ? result.net > 0 ? 'win' : 'loss' : null;
              const playing = active && game?.turn?.hand === index;
              return <div className={`bj-hand${playing ? ' bj-hand-active' : ''}`} key={`${roundId}:${hand.id}`}>
                <div className="bj-hand-meta">
                  <Score total={hand.total} />
                  {hands.length > 1 && <small>Hand {index + 1}</small>}
                </div>
                <CardHand label={`Seat ${position} hand ${index + 1}`} cards={renderCards(hand.cards, roundId + ':' + hand.id)} />
                <div className="bj-bet" aria-label={`${hand.stake} chips wagered`}>
                  <span className="bj-chip-stack" aria-hidden="true">◎</span><span>{hand.stake}</span>
                  {flight && <span className="bj-chip-stack bj-chip-sweep" data-direction={flight} aria-hidden="true">◎</span>}
                </div>
                {hand.blackjack && !result && <strong className="bj-blackjack-flash">Blackjack!</strong>}
                {hand.total.best > 21 && !result && <strong className="bj-bust">Bust</strong>}
                {result && <strong role="status" className={`bj-result bj-result-${result.outcome}`}>
                  {outcomeLabel[result.outcome]}{result.net !== 0 && ` ${result.net > 0 ? '+' : '−'}${Math.abs(result.net)}`}
                </strong>}
              </div>;
            })}</div> : <div className="bj-empty-bet"><span>{member?.ready ? 'Ready' : table.stake}</span></div>}
          </section>;
        })}
      </div>
    </div>
    {controls}
  </section>;
}
