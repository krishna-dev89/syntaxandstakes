import { useLayoutEffect, useRef } from 'react';
import type { Card } from './useDealQueue';

const suits: Record<string, string> = { '♠': 'spades', '♥': 'hearts', '♦': 'diamonds', '♣': 'clubs' };
const ranks: Record<string, string> = { A: 'Ace', J: 'Jack', Q: 'Queen', K: 'King' };

export function PlayingCard({ card, faceUp = false }: { card?: Card; faceUp?: boolean }) {
  const visible = Boolean(card && faceUp);
  const previous = useRef(visible);
  const surface = useRef<HTMLSpanElement>(null);
  const shade = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const changed = previous.current !== visible;
    previous.current = visible;
    if (!changed || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const lift = surface.current?.animate?.(
      [{ transform: 'translateY(0)' }, { transform: 'translateY(-7px)' }, { transform: 'translateY(0)' }],
      { duration: 270, easing: 'ease-in-out' },
    );
    const shadow = shade.current?.animate?.([{ opacity: .55 }, { opacity: .23 }, { opacity: .55 }], 270);
    return () => { lift?.cancel(); shadow?.cancel(); };
  }, [visible]);
  return <span className="deal-card" ref={surface} data-face-up={visible} role="img"
    aria-label={card && visible ? `${ranks[card.rank] ?? card.rank} of ${suits[card.suit] ?? card.suit}` : 'Face-down playing card'}>
    <span className="deal-card-shade" ref={shade} aria-hidden="true" />
    <span className="deal-card-rotor" aria-hidden="true">
      <span className={`deal-card-front deal-card-face${card && '♥♦'.includes(card.suit) ? ' red' : ''}`}>
        {card && <>
          <span className="deal-card-index">{card.rank}<small>{card.suit}</small></span>
          <span className="deal-card-suit">{card.suit}</span>
          <span className="deal-card-index bottom">{card.rank}<small>{card.suit}</small></span>
        </>}
      </span>
      <span className="deal-card-back deal-card-face"><span>♠</span></span>
    </span>
  </span>;
}
