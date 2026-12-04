import { useEffect, useRef } from 'react';
import { landingAngle, pocketColor, pockets, pocketStep, spinFrame } from './wheel';

const point = (angle: number, radius: number) => {
  const rad = angle * Math.PI / 180;
  return [200 + Math.sin(rad) * radius, 200 - Math.cos(rad) * radius];
};

function wedge(index: number) {
  const from = (index - .5) * pocketStep;
  const to = (index + .5) * pocketStep;
  return `M ${point(from, 159)} A 159 159 0 0 1 ${point(to, 159)} L ${point(to, 120)} A 120 120 0 0 0 ${point(from, 120)} Z`;
}

export type RouletteSpin = { round: number; winning: number; previous: number; starts: number; duration: number };

export function RouletteWheel({ spin, settled }: { spin?: RouletteSpin; settled?: number }) {
  const wheel = useRef<SVGGElement>(null);
  const orbit = useRef<SVGGElement>(null);
  const ball = useRef<SVGGElement>(null);
  const round = spin?.round;
  const winning = spin?.winning;
  const previous = spin?.previous;
  const starts = spin?.starts;
  const duration = spin?.duration;
  const positioned = settled !== undefined;

  useEffect(() => {
    const rotor = wheel.current;
    const path = orbit.current;
    const marble = ball.current;
    if (!rotor || !path || !marble) return;
    const paint = ({ wheel, ball, radius }: ReturnType<typeof spinFrame>) => {
      rotor.style.transform = `rotate(${wheel}deg)`;
      path.style.transform = `rotate(${ball}deg)`;
      marble.style.transform = `translateY(-${radius}px)`;
    };
    if (winning === undefined || starts === undefined || duration === undefined || duration <= 0) {
      paint({ wheel: landingAngle(settled ?? 0), ball: 0, radius: 132 });
      return;
    }
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    function animate(now: number) {
      const time = Math.max(0, Math.min(1, (now - starts!) / duration!));
      if (motion.matches) {
        paint(time === 1 ? spinFrame(1, winning!, previous) : { wheel: landingAngle(previous ?? 0), ball: -28, radius: 169 });
      } else {
        paint(spinFrame(time, winning!, previous));
      }
      if (time < 1) frame = requestAnimationFrame(animate);
    }
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [round, winning, previous, starts, duration, settled]);

  return <svg className="rw-wheel" viewBox="0 0 400 400" aria-label="European single-zero roulette wheel" role="img">
    <defs>
      <linearGradient id="rw-gold" x2="1" y2="1"><stop stopColor="#503118" /><stop offset=".27" stopColor="#ecca82" />
        <stop offset=".48" stopColor="#ae6c34" /><stop offset=".71" stopColor="#fbe0a1" /><stop offset="1" stopColor="#714625" /></linearGradient>
      <radialGradient id="rw-felt"><stop stopColor="#3c231b" /><stop offset="1" stopColor="#160e10" /></radialGradient>
      <radialGradient id="rw-cone" cx=".38" cy=".33"><stop stopColor="#f7d99a" /><stop offset=".21" stopColor="#74492c" />
        <stop offset=".55" stopColor="#21181a" /><stop offset=".87" stopColor="#432823" /><stop offset="1" stopColor="#ad774c" /></radialGradient>
      <radialGradient id="rw-ball" cx=".34" cy=".26"><stop stopColor="#fffdf1" /><stop offset=".6" stopColor="#f3e1b9" /><stop offset="1" stopColor="#9b7757" /></radialGradient>
    </defs>
    <circle cx="200" cy="200" r="190" fill="url(#rw-gold)" stroke="#f1cc82" strokeWidth="2" />
    <circle cx="200" cy="200" r="178" fill="#1e1719" stroke="#715035" strokeWidth="4" />
    <circle cx="200" cy="200" r="173" fill="url(#rw-felt)" stroke="#bf9b64" strokeWidth="1.5" />
    <circle cx="200" cy="200" r="161" fill="none" stroke="#6b4530" strokeWidth="2" />
    <g className="rw-rotating" ref={wheel} data-rotor="">
      {pockets.map((pocket, index) => {
        const angle = index * pocketStep;
        const [x, y] = point(angle, 146);
        return <g key={pocket}>
          <path d={wedge(index)} className={`rw-pocket ${pocketColor(pocket)}`} stroke="#bd9966" strokeWidth="1" />
          <text x={x} y={y} transform={`rotate(${angle} ${x} ${y})`} textAnchor="middle" dominantBaseline="central">{pocket}</text>
        </g>;
      })}
      <circle cx="200" cy="200" r="119" fill="#392721" stroke="url(#rw-gold)" strokeWidth="5" />
      <circle cx="200" cy="200" r="106" fill="url(#rw-cone)" stroke="#97653d" strokeWidth="3" />
      <circle cx="200" cy="200" r="83" fill="none" stroke="#e8bd7955" strokeWidth="1" />
      <path d="M200 119v162m-81-81h162" stroke="url(#rw-gold)" strokeWidth="6" strokeLinecap="round" />
      <circle cx="200" cy="200" r="27" fill="url(#rw-gold)" stroke="#d8af6a" strokeWidth="3" />
      <circle cx="200" cy="200" r="12" fill="#f9dea1" stroke="#62412d" strokeWidth="2" />
    </g>
    <g ref={orbit} className="rw-rotating" visibility={spin || positioned ? 'visible' : 'hidden'}>
      <g ref={ball} data-ball=""><circle cx="201.7" cy="202.1" r="5.9" fill="#0b0809" opacity=".62" />
        <circle cx="200" cy="200" r="5.2" fill="url(#rw-ball)" stroke="#fff1cb" strokeWidth=".52" /></g>
    </g>
    <path d="M187 15h26l-13 17Z" fill="#ffe6a0" stroke="#523923" strokeWidth="1.5" />
  </svg>;
}
