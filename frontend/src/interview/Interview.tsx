import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Clackwell } from './Clackwell';
import { OwlPortrait } from '../commentator';
import { canCounter, createMatch, difficulties, nextQuestion, questions, resolveExchange } from './game';
import type { Difficulty, Match, Response } from './game';
import { recordVerdict, useInterviewRecord } from './record';
import './interview.css';

type Phase = 'intro' | 'typing' | 'answering' | 'reaction' | 'verdict';
const points = (score: number) => ({ transform: `scaleX(${score / 100})` });

function Meter({ name, value, hit, amount }: {
  name: string; value: number; hit: boolean; amount?: number;
}) {
  return <div className={`interview-meter ${name.toLowerCase()}${hit ? ' is-hit' : ''}`}>
    <div><span>{name}</span><strong>{value}<span>/100</span></strong></div>
    <div className="interview-meter-track" role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
      <span style={points(value)} />
    </div>
    {hit && <span className="interview-damage" aria-hidden="true">−{amount}</span>}
  </div>;
}

export function Interview() {
  const [params] = useSearchParams();
  const panel = params.get('panel') === '1';
  const [difficulty, setDifficulty] = useState<Difficulty>('Normal');
  const [match, setMatch] = useState<Match>();
  const [phase, setPhase] = useState<Phase>('intro');
  const phaseRef = useRef<Phase>('intro');
  const deadline = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const [typed, setTyped] = useState(0);
  const [remaining, setRemaining] = useState(10_000);
  const { wins, losses } = useInterviewRecord();
  const totalTime = difficulties[difficulty].seconds * 1000;
  const question = match ? questions[match.order[match.cursor]] : undefined;
  const rookAsks = panel && !!match && match.turn % 2 === 0;
  const interviewer = rookAsks ? 'Rook' : 'Clackwell';
  const prompt = question ? difficulty === 'Hard' || rookAsks ? question.hardPrompt : question.prompt : '';

  const changePhase = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  function start() {
    setMatch(createMatch());
    setRemaining(totalTime);
    setTyped(0);
    changePhase('typing');
  }

  const answer = useCallback((response: Response) => {
    if (phaseRef.current !== 'answering' || !match) return;
    const result = resolveExchange(match, performance.now() >= deadline.current ? 'timeout' : response);
    if (result === match) return;
    changePhase('reaction');
    setMatch(result);
    if (result.outcome) recordVerdict(result.outcome);
  }, [changePhase, match]);

  function continueInterview() {
    if (!match || phaseRef.current !== 'reaction') return;
    if (match.outcome) {
      changePhase('verdict');
    } else {
      setMatch(nextQuestion(match));
      setRemaining(totalTime);
      setTyped(0);
      changePhase('typing');
    }
  }

  useEffect(() => {
    if (phase === 'intro') return;
    if (phase !== 'answering') heading.current?.focus({ preventScroll: true });
  }, [phase]);

  useEffect(() => {
    if (phase !== 'typing') return;
    const started = performance.now();
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = reduced ? 0 : Math.min(850, prompt.length * 12);
    let frame = 0;
    function write(now: number) {
      const fraction = duration ? Math.max(0, Math.min(1, (now - started) / duration)) : 1;
      setTyped(Math.floor(prompt.length * fraction));
      if (fraction >= 1) {
        deadline.current = performance.now() + totalTime;
        changePhase('answering');
      } else {
        frame = requestAnimationFrame(write);
      }
    }
    frame = requestAnimationFrame(write);
    return () => cancelAnimationFrame(frame);
  }, [changePhase, phase, prompt, totalTime]);

  useEffect(() => {
    if (phase !== 'answering') return;
    const tick = () => {
      const left = Math.max(0, deadline.current - performance.now());
      setRemaining(left);
      if (!left) answer('timeout');
    };
    const timer = window.setInterval(tick, 60);
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [answer, phase]);

  const confidence = match?.confidence ?? 100;
  const mood = confidence > 60 ? 'Confident' : confidence > 20 ? 'Nervous' : 'Panicking';
  const hit = phase === 'reaction' ? match?.reaction : undefined;
  const hired = match?.outcome === 'hired';

  return <main className="interview-page">
    <header className="interview-header">
      <Link to="/">♠ <span>Syntax &amp; Stakes</span></Link>
      <p>{wins} hired <span aria-hidden="true">·</span> {losses} passed over</p>
    </header>
    <div className="interview-title">
      <p className="interview-eyebrow"><span className="vault-diamond" aria-hidden="true" /> Violet Vault is hiring</p>
      <h1>The <em>Interview.</em></h1>
    </div>
    <section className="interview-arena" aria-label="Interview match">
      <div className="interview-meters">
        <Meter name="Confidence" value={confidence} hit={hit?.target === 'confidence'} amount={hit?.amount} />
        <Meter name="Patience" value={match?.patience ?? 100} hit={hit?.target === 'patience'} amount={hit?.amount} />
      </div>
      <div className="interview-roster">
        <div className="interview-contender candidate" data-mood={mood === 'Confident' ? 'happy' : mood === 'Nervous' ? 'missed' : 'annoyed'} data-confidence={mood.toLowerCase()}>
          <div className="interview-portrait"><OwlPortrait pose={mood} label="Hootsworth the owl" /></div>
          <div><p className="interview-eyebrow">Candidate</p><h2>Hootsworth</h2><span className="interview-mood">{mood}</span></div>
        </div>
        <span className="interview-versus" aria-hidden="true">VS</span>
        <div className="interview-contender interviewer">
          <div className="interview-portrait" data-mood="smug">{rookAsks ? <OwlPortrait pose="smug" label="Rook" /> : <Clackwell />}</div>
          <div><p className="interview-eyebrow">Interviewer</p><h2>{interviewer}</h2><span className="interview-mood">Violet Vault</span></div>
        </div>
      </div>
      <div className="interview-stage">
        {phase === 'intro' && <div className="interview-intro">
          <h2>Make your case</h2>
          <p>{panel
            ? 'Clackwell and Rook take turns asking questions. Rook uses the tougher prompts. Wear down the panel’s patience before Hootsworth runs out of confidence.'
            : 'Wear down Clackwell’s patience before Hootsworth runs out of confidence.'}</p>
          <fieldset className="interview-difficulty">
            <legend>Difficulty</legend>
            {Object.entries(difficulties).map(([name, option]) => <label key={name}>
              <input type="radio" name="interview-difficulty" value={name} checked={difficulty === name}
                onChange={() => setDifficulty(name as Difficulty)} /><span>{name}<small>{option.label}</small></span>
            </label>)}
          </fieldset>
          <button className="primary" onClick={start}>Start interview</button>
        </div>}
        {(phase === 'typing' || phase === 'answering') && match && <>
          <div className="interview-question-header">
            <span className="interview-eyebrow">Question {match.turn}{panel && ` · ${interviewer}`}</span>
            <span className="interview-clock" role="timer" aria-label="Time remaining">{Math.ceil(remaining / 1000)}s</span>
          </div>
          <div className="interview-clock-track" aria-hidden="true"><span style={points(remaining / totalTime * 100)} /></div>
          <h2 ref={heading} tabIndex={-1} className="interview-question">
            <span className="mascot-sr-only">{prompt}</span>
            <span aria-hidden="true">{prompt.slice(0, typed)}{phase === 'typing' && <span className="interview-caret">▍</span>}</span>
          </h2>
          <div className="interview-replies" role="group" aria-label="Choose a reply">
            {match.replies.map(reply => <button key={reply.kind} disabled={phase !== 'answering'} onClick={() => answer(reply.kind)}>{reply.text}</button>)}
          </div>
          <div className="interview-combo">
            <span>Wit streak <strong>{match.streak}/3</strong></span>
            {canCounter(match) ? <button disabled={phase !== 'answering'} onClick={() => answer('super')}>Counter-Question</button>
              : <span>{match.superUsed ? 'Counter-Question used' : `Counter-Question unlocks after ${2 - match.wittyCount} more witty ${match.wittyCount === 1 ? 'reply' : 'replies'}`}</span>}
          </div>
        </>}
        {phase === 'reaction' && hit && <div className="interview-reaction">
          <p className="interview-eyebrow">{hit.target} −{hit.amount}</p>
          <h2 ref={heading} tabIndex={-1}>{hit.title}</h2>
          <blockquote>“{hit.line}” <cite>{interviewer}</cite></blockquote>
          <button className="primary" onClick={continueInterview}>{match?.outcome ? 'See verdict' : 'Next question'}</button>
        </div>}
        {phase === 'verdict' && <div className={`interview-verdict ${hired ? 'hired' : ''}`}>
          <h2 ref={heading} tabIndex={-1}>{hired ? 'YOU’RE HIRED!' : 'We’ll get back to you…'}</h2>
          <p>{hired ? 'Employee of the Month unlocked in the Syntax & Stakes lobby.' : 'Clackwell has filed the interview under “needs more feathers.”'}</p>
          <div><button className="primary" onClick={start}>Rematch</button> <button onClick={() => { setMatch(undefined); changePhase('intro'); }}>Change difficulty</button></div>
          <Link to={panel ? "/practice" : "/"}>{panel ? "Return to practice" : "Return to Syntax & Stakes"}</Link>
        </div>}
      </div>
    </section>
  </main>;
}
