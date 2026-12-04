import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canCounter, createMatch, nextQuestion, questions, resolveExchange } from '../src/interview/game.ts';

function reply(state, response) {
  return resolveExchange(nextQuestion(state), response);
}

test('three consecutive witty replies hit for 25, 25, and then 50', () => {
  let state = resolveExchange(createMatch(), 'witty');
  assert.equal(state.patience, 75);
  state = reply(state, 'witty');
  assert.equal(state.patience, 50);
  assert.ok(canCounter(state));
  assert.equal(resolveExchange(state, 'timeout'), state, 'the same exchange cannot resolve twice');
  state = reply(state, 'witty');
  assert.equal(state.reaction.amount, 50);
  assert.equal(state.outcome, 'hired');
});

test('Counter-Question is a one-use super and safe answers break the combo', () => {
  let state = createMatch();
  assert.equal(resolveExchange(state, 'super'), state);
  state = resolveExchange(state, 'witty');
  state = reply(state, 'safe');
  assert.equal(state.streak, 0);
  assert.equal(state.reaction.amount, 10);
  state = reply(state, 'witty');
  state = reply(state, 'super');
  assert.equal(state.patience, 5);
  assert.equal(state.reaction.amount, 35);
  assert.equal(canCounter(state), false);
  assert.equal(reply(state, 'safe').outcome, 'hired');
});

test('cringe and a timeout each drop confidence by 20 and can end the interview', () => {
  let state = resolveExchange(createMatch(), 'timeout');
  assert.equal(state.confidence, 80);
  for (let index = 0; index < 4; index++) state = reply(state, 'cringe');
  assert.equal(state.confidence, 0);
  assert.equal(state.patience, 100);
  assert.equal(state.outcome, 'rejected');
});

test('a long interview covers the whole shuffled deck and offers all three strengths', () => {
  let state = createMatch();
  const seen = [];
  for (let index = 0; index <= questions.length; index++) {
    seen.push(state.order[state.cursor]);
    assert.deepEqual(state.replies.map(reply => reply.kind).sort(), ['cringe', 'safe', 'witty']);
    state = nextQuestion(resolveExchange(state, 'safe'));
  }
  assert.equal(new Set(seen.slice(0, questions.length)).size, questions.length);
  assert.notEqual(seen.at(-1), seen.at(-2));
});
