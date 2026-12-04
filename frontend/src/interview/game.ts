export const difficulties = {
  Easy: { seconds: 14, label: '14 seconds' },
  Normal: { seconds: 10, label: '10 seconds' },
  Hard: { seconds: 7, label: '7 seconds' },
} as const;

export type Difficulty = keyof typeof difficulties;
export type ReplyKind = 'witty' | 'safe' | 'cringe';
export type Response = ReplyKind | 'timeout' | 'super';
type Reply = { kind: ReplyKind; text: string };

type Question = {
  prompt: string;
  hardPrompt: string;
  replies: [Reply, Reply, Reply];
};

function question(prompt: string, hardPrompt: string, witty: string, safe: string, cringe: string): Question {
  return { prompt, hardPrompt, replies: [
    { kind: 'witty', text: witty }, { kind: 'safe', text: safe }, { kind: 'cringe', text: cringe },
  ] };
}

export const questions: readonly Question[] = [
  question('Why should we hire you over our automated dealer?',
    'Our automated dealer works for free and never blinks. What exactly are you adding?',
    'It can deal a perfect hand. Can it convince four students that the Wi-Fi outage was suspense?',
    'I know the rules and I can explain them clearly.', 'I can also refuse to blink. Starting now.'),
  question('What would you do if the runaway signup button escaped?',
    'Your signup button has better footwork than you. Why is it still on payroll?',
    'Promote it to security. It already has three confirmed escapes and a flawless chase record.',
    'Give people a keyboard route and check that signup still works.', 'Chase it. That’s why I wore my running talons.'),
  question('How would you fill an empty High Card table?',
    'Four empty seats at High Card. You have one sentence before the projector judges you.',
    'Put “Aces welcome, kings optional” on the projector. The jacks will come just to complain.',
    'Announce the open seats in the lobby.', 'I’ll sit in all four chairs and see if anyone notices.'),
  question('Our Dice Duel keeps ending in ties. How would you keep people entertained?',
    'Your dice just tied for the fourth time. Sell me this riveting programming decision.',
    'Call it a diplomatic summit. Both sides get their chips back and absolutely nothing changes.',
    'Explain the refund and invite both players to roll again.', 'Add a third die and keep it in my pocket.'),
  question('What is your plan when a Blackjack player busts?',
    'A player just hit on 20 in front of the entire projector. Save the atmosphere.',
    'Call it a bold ceiling inspection. They found it, and the ceiling found them.',
    'Show the bust clearly and explain how the next hand starts.', 'Ask the dealer to check whether 27 is still above 21.'),
  question('The leaderboard is frozen. What do you tell the room?',
    'Your leaderboard froze during the final hand. Explain that without the phrase “technical difficulties.”',
    'For the first time tonight, nobody can lose their lead. Please enjoy this brief period of peace.',
    'Tell the room we’re reconnecting and will show the latest standings.', 'The chip leaders look great where they are. Let’s make it permanent.'),
  question('Why do you start every player with 500 play chips?',
    'Five hundred chips each sounds generous. Pitch it to a crow who counts the paper clips.',
    'Because everybody deserves enough imaginary wealth to make one spectacularly real decision.',
    'It gives newcomers a fair and consistent starting balance.', 'The number 499 made our logo feel unlucky.'),
  question('The dealer won’t reveal the hole card. Can you handle that kind of suspense?',
    'You have fifteen impatient spectators and one face-down card. Tell me why anyone should wait.',
    'Our projector finally has a plot twist. I’m not spoiling it for a room full of people who came for the reveal.',
    'Explain that everyone needs to finish their turn before it flips.', 'Whisper “please” to the card until it feels ready.'),
];

type Reaction = { target: 'confidence' | 'patience'; amount: number; title: string; line: string };

export type Match = {
  confidence: number;
  patience: number;
  streak: number;
  wittyCount: number;
  superUsed: boolean;
  order: number[];
  cursor: number;
  turn: number;
  replies: Reply[];
  reaction?: Reaction;
  outcome?: 'hired' | 'rejected';
};

export function shuffle<T>(items: readonly T[], random = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function shuffledQuestions() {
  return shuffle(questions.map((_, index) => index));
}

export function createMatch(): Match {
  const order = shuffledQuestions();
  return {
    confidence: 100, patience: 100, streak: 0, wittyCount: 0, superUsed: false,
    order, cursor: 0, turn: 1, replies: shuffle(questions[order[0]].replies),
  };
}

export const canCounter = (match: Match) => match.wittyCount >= 2 && !match.superUsed;

export function resolveExchange(match: Match, response: Response): Match {
  if (match.reaction || match.outcome || (response === 'super' && !canCounter(match))) return match;
  const streak = response === 'witty' ? match.streak + 1 : 0;
  const combo = streak === 3;
  const reactions: Record<Response, Reaction> = {
    witty: { target: 'patience', amount: combo ? 50 : 25, title: combo ? 'Triple-wit combo' : 'Witty comeback',
      line: combo ? 'Three in a row? Someone hide my question cards.' : 'That was annoyingly good. I’m writing it down in pencil.' },
    safe: { target: 'patience', amount: 10, title: 'Safe answer', line: 'Competent. My clipboard is mildly intrigued.' },
    cringe: { target: 'confidence', amount: 20, title: 'Cringe backfire', line: 'I’ll file that one under “flights of fancy.”' },
    timeout: { target: 'confidence', amount: 20, title: 'Time ran out', line: 'A dramatic pause. Perhaps a little too dramatic.' },
    super: { target: 'patience', amount: 35, title: 'Counter-Question',
      line: 'Why should you hire me as your interviewer? That was… not on my clipboard.' },
  };
  const reaction = reactions[response];
  const confidence = Math.max(0, match.confidence - (reaction.target === 'confidence' ? reaction.amount : 0));
  const patience = Math.max(0, match.patience - (reaction.target === 'patience' ? reaction.amount : 0));
  return {
    ...match, confidence, patience, reaction, streak: combo ? 0 : streak,
    wittyCount: match.wittyCount + Number(response === 'witty'), superUsed: match.superUsed || response === 'super',
    outcome: patience === 0 ? 'hired' : confidence === 0 ? 'rejected' : undefined,
  };
}

export function nextQuestion(match: Match): Match {
  if (!match.reaction || match.outcome) return match;
  let { order, cursor } = match;
  const previous = order[cursor];
  cursor++;
  if (cursor >= order.length) {
    order = shuffledQuestions();
    if (order[0] === previous) [order[0], order[1]] = [order[1], order[0]];
    cursor = 0;
  }
  return { ...match, order, cursor, turn: match.turn + 1, replies: shuffle(questions[order[cursor]].replies), reaction: undefined };
}
