// Pure timer and task rules. No DOM, storage or network here, so it can be tested on its own.
export const HANDOVER = 10_000; // pause between two steps
export const MAX_AUTO = 2; // unanswered timers in a row before the app stops and waits

const room = (id, n, i, c, t, steps) => ({
  id, n, i, c, t, steps: steps.map(([n, m], k) => ({ id: `${id}-${k}`, n, m, d: false })),
});

export const fresh = () => ({
  version: 1, cur: null, over: null, auto: 0, notes: [], log: [],
  // Room order matters: each room makes space for the next one.
  rooms: [
    room('ebay', 'eBay room', 'box', '#6d3bb0', '#fff', [
      ['Clear the doorway', 10], ['Throw away empty boxes and trash', 15],
      ['Group items: to list, to ship, to keep', 20], ['Clear one shelf for incoming items', 15],
      ['Label the shelves and bins', 15]]),
    room('guest', 'Guest room 2', 'bed', '#b5243b', '#fff', [
      ['Make three spots: sell, donate, trash', 10], ['Sort the first pile or box', 15],
      ['Take the trash out', 10], ['Sort the next pile or box', 15],
      ['Carry sell items to the eBay room', 15], ['Put donations in the car', 10],
      ['Clear what is left on the floor', 20], ['Sweep or vacuum', 15],
      ['Set up the bed', 20], ['Make the bed', 10]]),
    room('nursery', 'Baby nursery', 'crib', '#f6c833', '#24142e', [
      ['Move guest items to guest room 2', 15], ['Empty the closet', 20],
      ['Wipe down shelves and windowsills', 15], ['Choose the crib spot', 10],
      ['Sort baby clothes by size', 20]]),
    room('office', 'Office', 'desk', '#8f2a75', '#fff', [
      ['Clear the desktop', 15], ['Sort papers: keep, shred, recycle', 20],
      ['Put supplies in one drawer', 15], ['Tidy the cords', 10]]),
    room('laundry', 'Laundry space', 'wash', '#d6bdf0', '#24142e', [
      ['Clear the top of the machines', 10], ['Throw away empty bottles', 10],
      ['Group the detergents and supplies', 15], ['Set up a basket for each load type', 15]]),
  ],
});

export const getRoom = (S, id) => S.rooms.find((r) => r.id === id);
export const getStep = (S, p) => p && getRoom(S, p.room)?.steps.find((s) => s.id === p.step);

// The next unfinished step: same room first, then the first room that has one.
export function pick(S, roomId) {
  const mine = getRoom(S, roomId);
  const r = mine?.steps.some((s) => !s.d) ? mine : S.rooms.find((r) => r.steps.some((s) => !s.d));
  return r ? { room: r.id, step: r.steps.find((s) => !s.d).id } : null;
}

export function begin(S, p, now) {
  const s = getStep(S, p);
  S.over = null;
  S.cur = s ? { ...p, total: s.m * 60_000, left: s.m * 60_000, end: now + s.m * 60_000, run: true } : null;
}
export function pause(S, now) {
  if (S.cur?.run) { S.cur.left = Math.max(0, S.cur.end - now); S.cur.run = false; }
}
export function resume(S, now) {
  if (S.cur && !S.cur.run) { S.cur.end = now + S.cur.left; S.cur.run = true; }
}
export const remaining = (S, now) => (S.cur.run ? Math.max(0, S.cur.end - now) : S.cur.left);
export function stop(S) { S.cur = S.over = null; S.auto = 0; }

function handover(S, kind, now, roomId) {
  const p = pick(S, roomId);
  S.cur = null;
  S.over = p && { ...p, kind, until: kind === 'time' && S.auto >= MAX_AUTO ? 0 : now + HANDOVER };
}
export function finish(S, now) {
  const { room } = S.cur, s = getStep(S, S.cur);
  s.d = true;
  S.log.push({ id: s.id, n: s.n, at: now });
  S.auto = 0;
  handover(S, 'done', now, room);
}
export function undo(S, roomId, stepId) {
  getStep(S, { room: roomId, step: stepId }).d = false;
  const i = S.log.findLastIndex((l) => l.id === stepId);
  if (i >= 0) S.log.splice(i, 1);
}

// Time ran out: the unfinished step waits its turn right behind the next open one.
function defer(steps, id) {
  const i = steps.findIndex((s) => s.id === id);
  const next = steps.findIndex((s, k) => k > i && !s.d);
  if (next > 0) steps.splice(next, 0, steps.splice(i, 1)[0]);
}

// Applies everything that happened up to `now`, even if the phone was asleep. Returns when each event fell.
export function catchUp(S, now) {
  const events = [];
  for (;;) {
    if (S.cur?.run && S.cur.end <= now) {
      const { room, step, end } = S.cur;
      defer(getRoom(S, room).steps, step);
      S.auto++;
      handover(S, 'time', end, room);
      events.push(end);
    } else if (S.over?.until && S.over.until <= now) {
      const { room, step, until } = S.over;
      begin(S, { room, step }, until);
      events.push(until);
    } else return events;
  }
}

// Every phone alert that will be due if nobody touches the app from here on.
export function alerts(state, now) {
  const S = structuredClone(state), out = [];
  for (let guard = 0; guard < 10; guard++) {
    if (S.cur?.run) {
      const s = getStep(S, S.cur), mid = S.cur.end - S.cur.total / 2;
      if (mid > now) out.push({ at: mid, title: `Still on it?`, body: s.n });
      const end = S.cur.end;
      catchUp(S, end);
      const n = getStep(S, S.over);
      out.push({ at: end, title: S.over?.until ? 'Time is up. Moving on.' : 'Time is up. Still there?', body: n ? `Next: ${n.n}` : s.n });
    } else if (S.over?.until) catchUp(S, S.over.until);
    else break;
  }
  return out;
}

export const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
export function clock(ms) {
  const n = Math.ceil(ms / 1000);
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
}
