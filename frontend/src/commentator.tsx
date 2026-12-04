import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import './mascot.css';

const moodNames = {
  happy: 'Happy',
  bored: 'Bored',
  missed: 'Missed you',
  annoyed: 'Annoyed',
  cheering: 'Cheering',
  sad: 'Sad',
} as const;
type Mood = keyof typeof moodNames;

const lines = {
  rescued: ['I’m free! The floor is yours again.'],
  rouletteWin: ['A winning spin! Make some room on the felt.', 'That pocket had excellent taste in company.'],
  rouletteLoss: ['Oof. The wheel is a tough audience.', 'A quiet moment for those play chips.'],
  click: ['Nice move!', 'A fine choice. The felt approves!'],
  bottom: ['You made it all the way down. Enjoy the view!', 'Welcome to the basement. We keep the spare dice here!'],
  input: ['Every great player needs a name!', 'That name looks good on a leaderboard.'],
  hover: ['Hello! Looking for a lucky card?', 'Go on, pick a suit. Mine’s hearts!'],
  copy: ['A souvenir! Take some good luck with it.', 'One for your scrapbook.'],
  double: ['Two taps, twice the luck!', 'You’ve got my attention!'],
  resize: ['New floor plan! More room to spread my wings.', 'Look at all that extra room for the tables!'],
  dodge: ['That button saw you coming.', 'Nice lunge. The button has excellent footwork.', 'I’ve seen slower dice. Try again.'],
  surrender: ['Fine. You win.', 'Fine. I’ll deal you in.'],
  bored: ['Want to roll some dice before I start counting ceiling tiles?', 'The dice are starting to look bored, too.'],
  missed: ['You’re back! I was saving your seat.', 'You made it back before I changed the locks.'],
  return: ['There you are! Ready to play?', 'Welcome back to the felt.'],
};

type Reaction = keyof typeof lines;
type PlayerReaction = Exclude<Reaction, 'bored' | 'missed' | 'return' | 'rescued'>;
const CommentatorContext = createContext<(reaction: PlayerReaction) => void>(() => {});

export function useCommentator() {
  return useContext(CommentatorContext);
}

export function OwlPortrait({ pose, label = 'Owl dealer' }: { pose: string; label?: string }) {
  return <div className="owl-stage" role="img" aria-label={label}>
    <div key={pose} className="owl-motion">
      <div className="owl-face">
        <span className="owl-ear left" /><span className="owl-ear right" />
        <span className="owl-eye left"><i /></span><span className="owl-eye right"><i /></span>
        <span className="owl-brow left" /><span className="owl-brow right" />
        <span className="owl-cheek left" /><span className="owl-cheek right" />
        <span className="owl-mouth" /><span className="owl-beak" />
        <span className="owl-tie" />
      </div>
    </div>
  </div>;
}

export function Commentator({ children, rescued = false }: { children: ReactNode; rescued?: boolean }) {
  const pageOwnsOwl = ['/interview', '/feedback', '/roast'].includes(useLocation().pathname.toLowerCase().replace(/\/$/, ''));
  const [mood, setMood] = useState<Mood>('happy');
  const [message, setMessage] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const moodRef = useRef<Mood>('happy');
  const lastSpoken = useRef(-Infinity);
  const nextLine = useRef<Partial<Record<Reaction, number>>>({});
  const hideTimer = useRef<number>(undefined);
  const moodTimer = useRef<number>(undefined);
  const queuedTimer = useRef<number>(undefined);
  const queued = useRef<Reaction>(undefined);

  const changeMood = useCallback((next: Mood, duration?: number) => {
    window.clearTimeout(moodTimer.current);
    moodRef.current = next;
    setMood(next);
    if (duration) {
      moodTimer.current = window.setTimeout(() => {
        moodRef.current = 'happy';
        setMood('happy');
        setSpeaking(false);
        window.clearTimeout(hideTimer.current);
      }, duration);
    }
  }, []);

  const speak = useCallback((reaction: Reaction) => {
    const show = (action: Reaction) => {
      const index = nextLine.current[action] ?? 0;
      nextLine.current[action] = index + 1;
      lastSpoken.current = performance.now();
      setMessage(lines[action][index % lines[action].length]);
      setSpeaking(true);
      window.clearTimeout(hideTimer.current);
      hideTimer.current = window.setTimeout(() => setSpeaking(false), 3000);
    };
    const chase = reaction === 'dodge' || reaction === 'surrender';
    const rouletteResult = reaction === 'rouletteWin' || reaction === 'rouletteLoss';
    if (chase) changeMood('annoyed', 5000);
    if (rouletteResult) changeMood(reaction === 'rouletteWin' ? 'cheering' : 'sad', 5500);
    const remaining = 2000 - (performance.now() - lastSpoken.current);
    if (reaction === 'rescued') {
      window.clearTimeout(queuedTimer.current);
      queued.current = undefined;
      show(reaction);
    } else if (remaining <= 0 && !queued.current) {
      show(reaction);
    } else if (chase || rouletteResult) {
      if (queued.current !== 'surrender') queued.current = reaction;
      window.clearTimeout(queuedTimer.current);
      queuedTimer.current = window.setTimeout(() => {
        const action = queued.current;
        queued.current = undefined;
        if (action) show(action);
      }, Math.max(0, Math.ceil(remaining)));
    }
  }, [changeMood]);

  useEffect(() => {
    if (!rescued) return;
    changeMood('happy');
    speak('rescued');
  }, [rescued, changeMood, speak]);

  useEffect(() => {
    let wasAtBottom = false;
    let idleTimer: number | undefined;
    let wasHidden = document.hidden;

    const showingRouletteResult = () => moodRef.current === 'cheering' || moodRef.current === 'sad';

    function resetIdle() {
      window.clearTimeout(idleTimer);
      if (!document.hidden) {
        idleTimer = window.setTimeout(() => {
          if (showingRouletteResult()) return;
          changeMood('bored');
          speak('bored');
        }, 15_000);
      }
    }
    function activity() {
      if (document.hidden) return;
      if (moodRef.current === 'bored') {
        changeMood('happy');
        speak('return');
      }
      resetIdle();
    }
    function visibility() {
      if (document.hidden) {
        wasHidden = true;
        window.clearTimeout(idleTimer);
        if (!showingRouletteResult()) window.clearTimeout(moodTimer.current);
      } else if (wasHidden) {
        wasHidden = false;
        if (!showingRouletteResult()) {
          changeMood('missed', 5000);
          speak('missed');
        }
        resetIdle();
      }
    }
    function scroll() {
      activity();
      const page = document.scrollingElement;
      if (!page) return;
      const atBottom = page.scrollHeight > page.clientHeight + 16
        && page.scrollHeight - page.scrollTop - page.clientHeight <= 8;
      if (atBottom && !wasAtBottom) speak('bottom');
      wasAtBottom = atBottom;
    }
    function click(event: MouseEvent) {
      activity();
      if (event.target instanceof Element && event.target.closest('button, a[href]')) speak('click');
    }
    function input(event: Event) {
      if (event.target instanceof Element && event.target.matches('input, textarea, [contenteditable="true"]')) speak('input');
    }
    function hover(event: PointerEvent) {
      if (event.pointerType !== 'mouse' || !(event.target instanceof Element)) return;
      const art = event.target.closest('img, [role="img"], [data-mascot-art], .owl-stage');
      if (art && !(event.relatedTarget instanceof Node && art.contains(event.relatedTarget))) speak('hover');
    }
    const copy = () => speak('copy');
    const double = () => speak('double');
    const resize = () => speak('resize');
    window.addEventListener('mousemove', activity, { passive: true });
    window.addEventListener('keydown', activity);
    window.addEventListener('scroll', scroll, { passive: true, capture: true });
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('click', click);
    document.addEventListener('input', input);
    document.addEventListener('pointerover', hover);
    document.addEventListener('copy', copy);
    document.addEventListener('dblclick', double);
    resetIdle();
    return () => {
      window.removeEventListener('mousemove', activity);
      window.removeEventListener('keydown', activity);
      window.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('click', click);
      document.removeEventListener('input', input);
      document.removeEventListener('pointerover', hover);
      document.removeEventListener('copy', copy);
      document.removeEventListener('dblclick', double);
      window.clearTimeout(idleTimer);
      window.clearTimeout(hideTimer.current);
      window.clearTimeout(moodTimer.current);
      window.clearTimeout(queuedTimer.current);
    };
  }, [changeMood, speak]);

  return <CommentatorContext.Provider value={speak}>
    {children}
    {!pageOwnsOwl && <aside className="commentator" aria-label="Hootsworth, the dealer">
      <div className={`commentator-bubble${speaking ? ' is-speaking' : ''}`} aria-hidden="true">{message}</div>
      <span className="mascot-sr-only" role="status" aria-live="polite" aria-atomic="true">{speaking ? message : ''}</span>
      <div className="commentator-plaque" data-mood={mood}>
        <OwlPortrait pose={mood} />
        <div className="mascot-label"><strong>Hootsworth</strong><span>{moodNames[mood]}</span></div>
      </div>
    </aside>}
  </CommentatorContext.Provider>;
}
