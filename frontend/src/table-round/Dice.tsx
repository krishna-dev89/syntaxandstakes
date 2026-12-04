import type { CSSProperties } from 'react';

const faces = [
  { turn: 'rotateY(0deg)', pips: [5] },
  { turn: 'rotateY(90deg)', pips: [1, 9] },
  { turn: 'rotateX(90deg)', pips: [1, 5, 9] },
  { turn: 'rotateX(-90deg)', pips: [1, 3, 7, 9] },
  { turn: 'rotateY(-90deg)', pips: [1, 3, 5, 7, 9] },
  { turn: 'rotateY(180deg)', pips: [1, 3, 4, 6, 7, 9] },
];

const landings = [
  'rotateY(0deg)', 'rotateY(-90deg)', 'rotateX(-90deg)',
  'rotateX(90deg)', 'rotateY(90deg)', 'rotateY(180deg)',
];

export function Dice({ values, settled }: { values: number[]; settled: boolean }) {
  return <div className="duel-dice" role={settled ? 'img' : undefined}
    aria-label={settled ? `Rolled ${values.join(' and ')}` : undefined} aria-hidden={settled ? undefined : true}>
    {values.map((value, index) => <span className="duel-die" key={index} aria-hidden="true">
      <span className="duel-die-travel">
        <span className="duel-die-tumble">
          <span className="duel-cube" style={{ '--landing': landings[value - 1] } as CSSProperties}>
            {faces.map(({ turn, pips }) => <span className="duel-face" key={turn}
              style={{ '--face-turn': turn } as CSSProperties}>
              {pips.map(pip => <i key={pip} style={{ gridArea: `${Math.ceil(pip / 3)} / ${(pip - 1) % 3 + 1}` }} />)}
            </span>)}
          </span>
        </span>
      </span>
    </span>)}
  </div>;
}
