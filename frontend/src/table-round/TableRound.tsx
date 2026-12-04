import { useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { Round } from '../api';
import { PlayingCard } from '../cards/PlayingCard';
import { Dice } from './Dice';
import './table-round.css';

const slideTime = 440;
const firstFlip = 740;
const flipInterval = 360;
const flipTime = 270;
const rollTime = 1040;

export function TableRound({ round, summary }: { round: Round | null; summary: ReactNode }) {
  const [initialRoundId] = useState(round?.id);

  return round
    ? <RoundPlayback key={round.id} round={round} animate={round.id !== initialRoundId}>{summary}</RoundPlayback>
    : <p>Results will appear after the first round.</p>;
}

function RoundPlayback({ round, animate, children }: { round: Round; animate: boolean; children: ReactNode }) {
  const highCard = round.game === 'high-card';
  const doubleSix = round.entries.some(({ dice }) => dice?.[0] === 6 && dice?.[1] === 6);
  const [play] = useState(() => animate && !matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [revealed, setRevealed] = useState(0);
  const [finished, setFinished] = useState(!play);
  const count = round.entries.length;

  useEffect(() => {
    if (!play) return;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const timers = highCard ? Array.from({ length: count }, (_, i) =>
      window.setTimeout(() => setRevealed(i + 1), firstFlip + i * flipInterval)) : [];
    const resultTime = highCard ? firstFlip + (count - 1) * flipInterval + flipTime : rollTime;
    timers.push(window.setTimeout(() => setFinished(true), resultTime));

    function reduceMotion() {
      if (!motion.matches) return;
      timers.forEach(timer => window.clearTimeout(timer));
      setFinished(true);
    }

    motion.addEventListener('change', reduceMotion);
    return () => {
      timers.forEach(timer => window.clearTimeout(timer));
      motion.removeEventListener('change', reduceMotion);
    };
  }, [count, highCard, play]);

  return <>
    <div className="round-felt deal-table" data-play={play} data-double-six={play && doubleSix}
      style={{ '--slide-time': `${slideTime}ms`, '--roll-time': `${rollTime}ms` } as CSSProperties}>
      <ul className="round-contenders" aria-label={highCard ? 'Cards on the felt' : 'Dice on the felt'}>
        {round.entries.map(({ nickname, card, dice }, index) => <li key={nickname}>
          {card && <span className="high-card-slide" data-outcome={finished
            ? round.winners.includes(nickname) ? 'winner' : 'loser' : undefined}>
            <PlayingCard card={card} faceUp={finished || index < revealed} />
          </span>}
          {dice && <Dice values={dice} settled={finished} />}
          <strong>{nickname}</strong>
        </li>)}
      </ul>
    </div>
    <div className="round-announcement" aria-live="polite" aria-atomic="true">
      {finished ? children : <p>{highCard ? 'Dealing cards…' : 'Rolling dice…'}</p>}
    </div>
  </>;
}
