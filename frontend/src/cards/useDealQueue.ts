import { useCallback, useEffect, useRef, useState } from 'react';

export type Card = { rank: string; suit: string };
export type Deal = {
  tableId: string;
  roundId: string;
  seat: number;
  nickname: string;
  card: Card;
  faceUp: boolean;
  // Optional when the server deals more than one card to a seat.
  sequence?: number;
};
export type HandCard = { id: string; card?: Card; faceUp: boolean };

type Playback = {
  active: Deal | null;
  round: Deal | null;
  hands: Record<number, HandCard[]>;
  names: Record<number, string>;
};

const empty = (): Playback => ({ active: null, round: null, hands: {}, names: {} });
const identity = (deal: Deal) => JSON.stringify([deal.tableId, deal.roundId, deal.seat, deal.sequence ?? 0]);

export function useDealQueue() {
  const [playback, setPlayback] = useState<Playback>(empty);
  const state = useRef(playback);
  const pending = useRef<Deal[]>([]);
  const seen = useRef(new Set<string>());
  const delay = useRef<number | undefined>(undefined);
  const lastLanded = useRef(-Infinity);

  const start = useCallback(() => {
    if (state.current.active || delay.current !== undefined) return;
    const next = pending.current.shift();
    if (!next) return;
    const round = state.current.round;
    const sameRound = round?.roundId === next.roundId && round.tableId === next.tableId;
    state.current = {
      active: next, round: next, hands: sameRound ? state.current.hands : {},
      names: { ...(sameRound ? state.current.names : {}), [next.seat]: next.nickname },
    };
    setPlayback(state.current);
  }, []);

  const schedule = useCallback(() => {
    if (state.current.active || delay.current !== undefined || pending.current.length === 0) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const remaining = reduced ? 0 : 120 - (performance.now() - lastLanded.current);
    if (remaining <= 0) {
      start();
      return;
    }
    delay.current = window.setTimeout(() => {
      delay.current = undefined;
      start();
    }, Math.ceil(remaining));
  }, [start]);

  const enqueue = useCallback((deal: Deal) => {
    const id = identity(deal);
    if (seen.current.has(id)) return;
    seen.current.add(id);
    if (seen.current.size > 4096) {
      const oldest = seen.current.values().next().value;
      if (oldest !== undefined) seen.current.delete(oldest);
    }
    pending.current.push(deal);
    schedule();
  }, [schedule]);

  const complete = useCallback((deal: Deal) => {
    const current = state.current;
    if (current.active !== deal) return;
    const hand = current.hands[deal.seat] ?? [];
    state.current = {
      ...current, active: null,
      hands: { ...current.hands, [deal.seat]: [...hand, { id: identity(deal), card: deal.card, faceUp: deal.faceUp }] },
    };
    lastLanded.current = performance.now();
    setPlayback(state.current);
    schedule();
  }, [schedule]);

  useEffect(() => () => {
    window.clearTimeout(delay.current);
    delay.current = undefined;
  }, []);

  return { ...playback, enqueue, complete, busy: Boolean(playback.active) || pending.current.length > 0 };
}
