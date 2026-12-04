import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { OwlPortrait } from '../commentator';
import { Clackwell } from '../interview/Clackwell';
import './takeover.css';

type Phase = 'waiting' | 'breaking' | 'captured' | 'restoring' | 'rescued';
const triggerDelay = 40_000;
const breakDuration = 5000;

const impacts = [
  { selector: 'header a:first-child', x: -1, y: '-35vh', angle: -29 },
  { selector: '.nav-end, header > p, .projection-header > :last-child', x: 1, y: '-40vh', angle: 20 },
  { selector: 'main h1', x: -1, y: '40vh', angle: -15 },
  { selector: 'main .panel, main .interview-arena, main .roulette-layout, main section', x: 1, y: '68vh', angle: 15 },
  { selector: 'footer, main h2', x: -1, y: '25vh', angle: -9 },
  { selector: '.commentator-plaque', x: 1, y: '-45vh', angle: 17 },
];

export function Takeover({ children }: { children: (rescued: boolean) => ReactNode }) {
  const { pathname, search } = useLocation();
  const route = pathname.toLowerCase().replace(/\/$/, '');
  const practicing = /^\/practice(?:\/|$)/.test(route)
    || (route === '/interview' && new URLSearchParams(search).get('panel') === '1');
  const [phase, setPhase] = useState<Phase>('waiting');
  const site = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const animations = useRef<Animation[]>([]);
  const previousFocus = useRef<HTMLElement | null>(null);
  const motionDuration = useRef(breakDuration);

  useEffect(() => {
    if (practicing || phase !== 'waiting') return;
    const timer = window.setTimeout(() => {
      previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setPhase('breaking');
    }, triggerDelay);
    return () => window.clearTimeout(timer);
  }, [phase, practicing]);

  useEffect(() => () => animations.current.forEach(animation => animation.cancel()), []);

  useLayoutEffect(() => {
    if (phase === 'captured' && dialog.current) {
      dialog.current.showModal();
      heading.current?.focus();
    } else if (phase === 'rescued') {
      previousFocus.current?.focus({ preventScroll: true });
    }
  }, [phase]);

  useLayoutEffect(() => {
    if (phase !== 'breaking' || !site.current) return;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    motionDuration.current = reducedMotion ? 0 : breakDuration;
    if (reducedMotion) {
      setPhase('captured');
      return;
    }

    const touched = new Set<Element>();
    impacts.forEach(({ selector, x, y, angle }, i) => {
      const element = [...site.current!.querySelectorAll(selector)].find(candidate => !touched.has(candidate));
      if (!element || typeof element.animate !== 'function') return;
      touched.add(element);
      animations.current.push(element.animate([
        { transform: 'translate(0, 0) rotate(0deg)', opacity: 1, offset: 0 },
        { transform: `translate(${4 * x}px, 1px) rotate(${angle / 8}deg)`, opacity: 1, offset: .13 },
        { transform: `translate(${-10 * x}px, -3px) rotate(${-angle / 5}deg)`, opacity: 1, offset: .24 },
        { transform: `translate(${14 * x}px, 3px) rotate(${angle / 3}deg)`, opacity: 1, offset: .34 },
        { transform: `translate(${-8 * x}px, -4px) rotate(${-angle / 4}deg)`, opacity: .94, offset: .47 },
        { transform: `translate(${17 * x}px, 6px) rotate(${angle / 2}deg)`, opacity: .85, offset: .63 },
        { transform: `translate(${x * 26}vw, ${y}) rotate(${angle}deg)`, opacity: 0, offset: 1 },
      ], { duration: breakDuration - i * 115, delay: i * 115, fill: 'both', easing: 'ease-in-out' }));
    });
    const timer = window.setTimeout(() => setPhase('captured'), breakDuration);
    return () => window.clearTimeout(timer);
  }, [phase]);

  useLayoutEffect(() => {
    if (phase !== 'restoring') return;
    const duration = motionDuration.current;
    if (duration === 0) {
      setPhase('rescued');
      return;
    }
    for (const animation of animations.current) animation.reverse();
    const timer = window.setTimeout(() => {
      for (const animation of animations.current) animation.cancel();
      animations.current = [];
      setPhase('rescued');
    }, duration);
    return () => window.clearTimeout(timer);
  }, [phase]);

  function rescue() {
    dialog.current?.close();
    setPhase('restoring');
  }

  const disabled = phase !== 'waiting' && phase !== 'rescued';

  return <>
    <div className="takeover-site" data-takeover={phase} inert={disabled} ref={site}>{children(phase === 'rescued')}</div>
    {phase === 'captured' && <dialog ref={dialog} className="takeover-dialog" aria-labelledby="takeover-title"
      onCancel={event => event.preventDefault()}>
      <div className="takeover-brand">
        <Clackwell />
        <div>
          <p className="takeover-eyebrow">Clackwell presents Violet Vault</p>
          <h2 id="takeover-title" ref={heading} tabIndex={-1}>Don’t worry, we fixed it.</h2>
          <p className="takeover-tagline">Syntax &amp; Stakes couldn’t keep it together. We brought a clipboard.</p>
        </div>
      </div>
      <section className="takeover-cell" aria-label="Hootsworth's cage">
        <div className="takeover-cage" data-mood="scared">
          <OwlPortrait pose="scared" label="Hootsworth looks scared behind the bars" />
          <span className="takeover-bars" aria-hidden="true" />
          <button className="takeover-feather" type="button" aria-label="Tug the loose feather" onClick={rescue}>
            <span aria-hidden="true">❧</span>
          </button>
        </div>
        <div className="takeover-plea">
          <p className="takeover-eyebrow">Hootsworth · Scared</p>
          <p>“Help! Clackwell locked the cage.”</p>
          <p className="takeover-whisper">“Psst… the crooked feather by the bars looks loose.”</p>
        </div>
      </section>
    </dialog>}
    <span className="mascot-sr-only" role="status">
      {phase === 'restoring' ? 'Hootsworth is free. Restoring the floor.' : phase === 'rescued' ? 'The floor is restored.' : ''}
    </span>
  </>;
}
