import { useId } from 'react';

export function Clackwell() {
  const id = useId();
  const feathers = id + "-feathers";
  const beak = id + "-beak";
  return <svg className="clackwell" viewBox="0 0 140 136" role="img" aria-label="Clackwell, a plum crow carrying a clipboard">
    <defs>
      <linearGradient id={feathers} x2="0.8" y2="1">
        <stop stopColor="#995b98" /><stop offset="1" stopColor="#39243e" />
      </linearGradient>
      <linearGradient id={beak} x2="0" y2="1">
        <stop stopColor="#ffe0ac" /><stop offset="1" stopColor="#d18478" />
      </linearGradient>
    </defs>
    <path d="M24 92Q48 66 79 72Q104 76 113 110Q92 132 38 122L19 114Z" fill="#231b35" stroke="#dd95ad" strokeWidth="2" />
    <path d="m49 88 20 15 17-15-6 30H58Z" fill="#eac9d4" />
    <path d="M32 72Q20 50 41 31L33 15l27 6 16-13 2 15 23-3-10 13Q110 48 98 73Q85 96 50 88Z" fill={`url(#${feathers})`} stroke="#cc83a5" strokeWidth="2" />
    <path d="M84 60q23-17 39-8-9 19-37 24Z" fill={`url(#${beak})`} stroke="#452c45" strokeWidth="2" />
    <path d="M86 67q17 0 30-8" fill="none" stroke="#8a4e59" strokeWidth="2" strokeLinecap="round" />
    <circle cx="76" cy="54" r="13" fill="#f8d9dc" stroke="#2a2034" strokeWidth="3" />
    <circle cx="79" cy="56" r="4" fill="#2a2034" />
    <path d="m62 44 23 5m1 10 10 1" fill="none" stroke="#2a2034" strokeWidth="3" strokeLinecap="round" />
    <path d="m56 99 11-4v10l-11-3-9 4V95Z" fill="#efa68a" />
    <g transform="translate(91 86) rotate(13)">
      <rect width="26" height="39" rx="4" fill="#e7b093" stroke="#3b283b" strokeWidth="2" />
      <rect x="7" y="-3" width="12" height="7" rx="2" fill="#ffe0af" />
      <path d="M6 14h14M6 21h14M6 28h9" stroke="#7c4e66" strokeWidth="2" strokeLinecap="round" />
    </g>
  </svg>;
}

