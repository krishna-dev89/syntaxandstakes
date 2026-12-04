import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pocketAngle, pocketColor, pockets, spinFrame } from '../src/roulette/wheel.ts';

const angleGap = (a, b) => Math.abs(((a - b + 180) % 360 + 360) % 360 - 180);

test('European wheel has 37 unique pockets in clockwise order with standard colors', () => {
  assert.deepEqual([...pockets], [
    0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10,
    5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
  ]);
  assert.deepEqual(pockets.filter(number => pocketColor(number) === 'green'), [0]);
  assert.deepEqual(pockets.filter(number => pocketColor(number) === 'red').sort((a, b) => a - b),
    [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
});

test('every start and server-selected winner ends directly under the ball', () => {
  for (const previous of pockets) {
    for (const winner of pockets) {
      const first = spinFrame(0, winner, previous);
      const mid = spinFrame(.5, winner, previous);
      const last = spinFrame(1, winner, previous);
      assert.ok(angleGap(first.wheel + pocketAngle(previous), 0) < 1e-9);
      assert.ok(mid.wheel > first.wheel && mid.ball < first.ball);
      assert.ok(last.wheel > mid.wheel);
      assert.ok(angleGap(last.wheel + pocketAngle(winner), last.ball) < 1e-9);
      assert.ok(angleGap(last.ball, 0) < 1e-9);
      assert.equal(last.radius, 132);
    }
  }
});
