export const pockets = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10,
  5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
] as const;

export const pocketStep = 360 / pockets.length;
const reds = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const pocketColor = (number: number) => number === 0 ? 'green' : reds.has(number) ? 'red' : 'black';
const modulo = (angle: number) => ((angle % 360) + 360) % 360;
export const pocketAngle = (number: number) => pockets.findIndex(pocket => pocket === number) * pocketStep;
export const landingAngle = (number: number) => modulo(-pocketAngle(number));

export function spinFrame(progress: number, winning: number, previous = 0) {
  const start = landingAngle(previous);
  const end = start + 1800 + modulo(landingAngle(winning) - start);
  const wheelAt = (time: number) => end - (end - start) * (1 - time) ** 4;
  const approach = .71;
  const wheel = wheelAt(progress);
  const finalBall = -1440;
  const nearBall = finalBall + wheelAt(approach) - end + 2.8 * pocketStep;
  if (progress < approach) {
    const time = progress / approach;
    return {
      wheel, ball: nearBall + (-28 - nearBall) * (1 - time) ** 1.8,
      radius: 169 - 22 * time ** 3,
    };
  }
  const time = (progress - approach) / (1 - approach);
  const jiggle = Math.sin(time * Math.PI * 5) * (1 - time) ** 2;
  return {
    wheel,
    ball: finalBall + wheel - end + pocketStep * (2.8 * (1 - time) ** 2 + .34 * jiggle),
    radius: 132 + 15 * (1 - time) ** 2 + 5 * jiggle,
  };
}
