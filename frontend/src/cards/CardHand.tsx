import type { CSSProperties } from 'react';
import { PlayingCard } from './PlayingCard';
import type { HandCard } from './useDealQueue';

export function CardHand({ cards, label = 'Card hand' }: { cards: readonly HandCard[]; label?: string }) {
  return <div className="card-hand" role="group" aria-label={label} style={{ '--hand-gaps': Math.max(1, cards.length - 1) } as CSSProperties}>
    {cards.map(({ id, card, faceUp }, index) => {
      const center = index - (cards.length - 1) / 2;
      const angle = Math.max(-12, Math.min(12, center * 6));
      return <span key={id} className="hand-slot" style={{
        '--index': center, '--angle': `${angle}deg`, '--drop': `${Math.abs(angle) / 2}px`,
      } as CSSProperties}><PlayingCard card={card} faceUp={faceUp} /></span>;
    })}
  </div>;
}
