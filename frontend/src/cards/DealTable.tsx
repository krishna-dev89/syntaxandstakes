import { useEffect, useLayoutEffect, useRef } from 'react';
import type { Socket } from 'socket.io-client';
import { createPortal } from 'react-dom';
import type { Round } from '../api';
import { CardHand } from './CardHand';
import { PlayingCard } from './PlayingCard';
import { useDealQueue } from './useDealQueue';
import type { Deal } from './useDealQueue';
import './cards.css';

export function useTableDeals(socket: Socket, tableId?: string) {
  const queue = useDealQueue();
  const { enqueue } = queue;
  useEffect(() => {
    const receive = (deal: Deal) => {
      if (typeof deal.seat === 'number' && (!tableId || deal.tableId === tableId)) enqueue(deal);
    };
    socket.on('card_dealt', receive);
    return () => { socket.off('card_dealt', receive); };
  }, [socket, tableId, enqueue]);
  return queue;
}

type FlightProps = {
  deal: Deal;
  measure: (seat: number) => { from: DOMRect; to: DOMRect } | undefined;
  complete: (deal: Deal) => void;
};

function DealFlight({ deal, measure, complete }: FlightProps) {
  const flight = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = flight.current;
    const rotor = el?.querySelector<HTMLElement>('.deal-card-rotor');
    const shadow = el?.querySelector<HTMLElement>('.deal-flight-shadow');
    const position = measure(deal.seat);
    if (!el || !rotor || !shadow || !position || !el.animate
      || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      let cancelled = false;
      queueMicrotask(() => { if (!cancelled) complete(deal); });
      return () => { cancelled = true; };
    }
    const { from, to } = position;
    const x = from.left + (from.width - to.width) / 2 - to.left;
    const y = from.top + (from.height - to.height) / 2 - to.top;
    const arc = Math.min(58, Math.max(12, Math.abs(x) * .22));
    el.style.left = `${to.left}px`;
    el.style.top = `${to.top}px`;
    el.style.setProperty('--card-width', `${to.width}px`);
    const travel = el.animate([
      { transform: `translate(${x}px, ${y}px) rotate(-17deg) scale(.88)`, opacity: .55, offset: 0, easing: 'ease-out' },
      { transform: `translate(${x * .38}px, ${y * .38 - arc}px) rotate(12deg) scale(1.04)`, opacity: 1, offset: .32, easing: 'ease-out' },
      { transform: 'translateY(0) rotate(0deg) scale(1)', opacity: 1, offset: .67, easing: 'ease-out' },
      { transform: `translateY(${deal.faceUp ? -7 : 0}px) scale(1)`, opacity: 1, offset: .83 },
      { transform: 'translateY(0) rotate(0deg) scale(1)', opacity: 1, offset: 1 },
    ], { duration: 450, fill: 'both' });
    const flip = deal.faceUp ? rotor.animate(
      [{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(90deg)' }, { transform: 'rotateY(0deg)' }],
      { duration: 170, delay: 280, easing: 'ease-in-out', fill: 'both' },
    ) : undefined;
    const shading = shadow.animate(
      [{ opacity: .35 }, { opacity: .65, offset: .65 }, { opacity: .24, offset: .83 }, { opacity: .49 }],
      { duration: 450, fill: 'both' },
    );
    void travel.finished.then(() => complete(deal), () => {});
    return () => {
      travel.cancel();
      flip?.cancel();
      shading.cancel();
    };
  }, [complete, deal, measure]);

  return createPortal(<div className="deal-flight" ref={flight} aria-hidden="true">
    <span className="deal-flight-shadow" />
    <PlayingCard card={deal.card} />
  </div>, document.body);
}

type Props = {
  queue: ReturnType<typeof useDealQueue>;
  seats: readonly (string | undefined)[];
  latestRound?: Round | null;
};

export function DealTable({ queue, seats, latestRound }: Props) {
  const shoe = useRef<HTMLDivElement>(null);
  const destinations = useRef(new Map<number, HTMLDivElement>());
  const measure = useRef((seat: number) => {
    const from = shoe.current?.getBoundingClientRect();
    const to = destinations.current.get(seat)?.getBoundingClientRect();
    if (!from || !to) return;
    return { from, to };
  }).current;

  const useQueued = queue.busy || queue.round?.roundId === latestRound?.id;
  const latestCards = latestRound?.game === 'high-card' ? latestRound.entries : [];
  return <div className="deal-table">
    <div className="deal-table-top"><span>High Card</span>
      <div className="shoe"><span>Dealer shoe</span><div className="shoe-card" ref={shoe}><PlayingCard /></div></div>
    </div>
    <div className="deal-seats">
      {seats.map((nickname, index) => {
        const label = queue.busy ? queue.names[index] ?? nickname : nickname;
        const entry = latestCards.find(result => result.nickname === nickname);
        const cards = useQueued
          ? label === queue.names[index] ? queue.hands[index] ?? [] : []
          : entry?.card && latestRound ? [{ id: latestRound.id + ':' + index, card: entry.card, faceUp: true }] : [];
        return <div className="deal-seat" key={index}>
          <div className="deal-seat-landing" ref={el => {
            if (el) destinations.current.set(index, el);
            else destinations.current.delete(index);
          }} aria-hidden="true" />
          <CardHand cards={cards} label={`Seat ${index + 1} hand`} />
          <span className="deal-seat-label">{label || `Seat ${index + 1}`}</span>
        </div>;
      })}
    </div>
    {queue.active && <DealFlight key={`${queue.active.roundId}:${queue.active.seat}:${queue.active.sequence ?? 0}`}
      deal={queue.active} measure={measure} complete={queue.complete} />}
  </div>;
}
