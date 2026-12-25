import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../public/logic.js';

const T = 1_800_000_000_000, MIN = 60_000;
const started = () => { const S = L.fresh(); L.begin(S, L.pick(S), T); return S; };

test('starts with the eBay room', () => assert.deepEqual(L.pick(L.fresh()), { room: 'ebay', step: 'ebay-0' }));

test('pause keeps the time left', () => {
  const S = started();
  L.pause(S, T + 4 * MIN);
  assert.equal(L.remaining(S, T + 99 * MIN), 6 * MIN);
  L.resume(S, T + 100 * MIN);
  assert.equal(S.cur.end, T + 106 * MIN);
  assert.deepEqual(L.catchUp(S, T + 105 * MIN), []);
});

test('done logs the step, moves on after the handover, and can be undone', () => {
  const S = started();
  L.finish(S, T + MIN);
  assert.equal(S.log.length, 1);
  L.catchUp(S, T + MIN + L.HANDOVER);
  assert.equal(S.cur.step, 'ebay-1');
  L.undo(S, 'ebay', 'ebay-0');
  assert.equal(S.log.length, 0);
  assert.equal(L.pick(S).step, 'ebay-0');
});

test('an expired step waits right behind the next one', () => {
  const S = started();
  L.catchUp(S, T + 10 * MIN);
  assert.equal(S.over.step, 'ebay-1');
  assert.deepEqual(S.rooms[0].steps.slice(0, 3).map((s) => s.id), ['ebay-1', 'ebay-0', 'ebay-2']);
});

test('sleeping for hours stops after two unanswered timers', () => {
  const S = started();
  const ev = L.catchUp(S, T + 600 * MIN);
  assert.equal(ev.length, 3);
  assert.equal(S.cur, null);
  assert.equal(S.over.until, 0);
  assert.ok(S.rooms.every((r) => r.steps.every((s) => !s.d)));
});

test('alerts match what catchUp will do and do not change the state', () => {
  const S = started(), before = JSON.stringify(S), a = L.alerts(S, T);
  assert.equal(JSON.stringify(S), before);
  assert.deepEqual(a.map((x) => (x.at - T) / 1000), [300, 600, 1060, 1510]);
  assert.match(a[3].title, /Still there/);
  const ends = L.catchUp(S, T + 600 * MIN);
  assert.equal(ends[0], a[1].at);
  assert.equal(ends[2], a[3].at);
});

test('no alerts while paused or stopped', () => {
  const S = started();
  L.pause(S, T + MIN);
  assert.deepEqual(L.alerts(S, T), []);
  L.stop(S);
  assert.deepEqual(L.alerts(S, T), []);
});

test('finishing the last step ends cleanly; a lone step repeats', () => {
  const S = L.fresh();
  S.rooms.forEach((r) => r.steps.forEach((s) => { s.d = true; }));
  S.rooms[0].steps[4].d = false;
  L.begin(S, L.pick(S), T);
  L.catchUp(S, T + 15 * MIN);
  assert.equal(S.over.step, 'ebay-4');
  L.begin(S, L.pick(S), T);
  L.finish(S, T);
  assert.equal(S.over, null);
  assert.equal(L.pick(S), null);
});
