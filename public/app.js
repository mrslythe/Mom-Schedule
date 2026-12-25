import * as L from './logic.js';
import { pushStatus, turnOn, sync } from './push.js';

const KEY = 'task-manager';
const app = document.getElementById('app');
const icon = {
  box: '<path d="M15 35 50 20l35 15v38L50 88 15 73zM15 35l35 15 35-15M50 50v38M32 28l35 15"/>',
  bed: '<path d="M12 80V30M12 66h76v14M88 66V54q0-10-10-10H42v22M12 44h30"/><circle cx="27" cy="54" r="7"/>',
  crib: '<path d="M16 22v64M84 22v64M16 36h68M16 72h68M30 36v36M43 36v36M57 36v36M70 36v36"/>',
  desk: '<path d="M10 56h80M18 56v32M82 56v32M56 56v18h26M30 56h20M40 56V38L56 24M48 16l18 16"/>',
  wash: '<rect x="18" y="12" width="64" height="76" rx="8"/><path d="M18 30h64M28 21h8"/><circle cx="50" cy="58" r="19"/><path d="M33 60q9-8 17 0t17 0"/>',
};

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s?.version === 1 && Array.isArray(s.rooms)) return s;
  } catch { /* start fresh */ }
  return L.fresh();
}
let S = load();
let ui = { v: 'home' }; // which screen is showing; the timer itself lives in S
let msg = '';

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { msg = 'This phone is not letting the app save. Free up some space, then try again.'; }
}
// Call after anything that changes when the next alert is due.
const timerChanged = () => sync(L.alerts(S, Date.now()));

let audio;
function chime() {
  try {
    audio ??= new AudioContext();
    audio.resume();
    [660, 880, 1100].forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.22;
      o.frequency.value = f;
      g.gain.setValueAtTime(0.5, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
      o.connect(g).connect(audio.destination);
      o.start(t);
      o.stop(t + 0.7);
    });
  } catch { /* sound is a bonus */ }
}

const E = (x) => String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const B = (a, label, cls = '', v = '') => `<button class="${cls}" data-a="${a}" data-v="${E(v)}">${label}</button>`;
const start = (p) => { S.auto = 0; chime(); L.begin(S, p, Date.now()); timerChanged(); };

const act = {
  home() { ui = { v: 'home' }; },
  room(id) { ui = { v: 'room', room: id }; },
  pick() { start(L.pick(S)); },
  start(id) { start({ room: ui.room, step: id }); },
  undo(id) { L.undo(S, ui.room, id); },
  done() { chime(); L.finish(S, Date.now()); if (!S.over) ui = { v: 'all' }; timerChanged(); },
  pause() { S.cur.run ? L.pause(S, Date.now()) : L.resume(S, Date.now()); timerChanged(); },
  stop() { L.stop(S); ui = { v: 'home' }; timerChanged(); },
  now() { start(S.over); },
  side() { L.pause(S, Date.now()); ui = { v: 'side' }; timerChanged(); },
  back() { L.resume(S, Date.now()); ui = { v: 'home' }; timerChanged(); },
  clear(i) { S.notes.splice(i, 1); },
  edit() { ui.edit = !ui.edit; },
  change(id) { ui = { v: 'step', room: ui.room, step: id }; },
  del() {
    if (!ui.sure) { ui.sure = true; return; }
    const r = L.getRoom(S, ui.room);
    r.steps = r.steps.filter((s) => s.id !== ui.step);
    ui = { v: 'room', room: ui.room, edit: true };
  },
  cancel() { ui = { v: 'room', room: ui.room, edit: true }; },
  async alerts() {
    try {
      msg = await turnOn() ? 'A test alert is on its way.' : '';
    } catch (e) { console.warn(e); msg = 'Alerts could not be turned on. Check the internet connection and try again.'; }
  },
};
const submit = {
  note(f) { const n = f.note.value.trim(); if (n) S.notes.push(n); act.back(); },
  add(f) {
    const n = f.name.value.trim();
    if (n) L.getRoom(S, ui.room).steps.push({ id: crypto.randomUUID(), n, m: +f.min.value, d: false });
  },
  step(f) {
    const n = f.name.value.trim();
    if (n) Object.assign(L.getStep(S, ui), { n, m: +f.min.value });
    act.cancel();
  },
};

const tips = {
  install: () => '<section class="tip"><h1>Put this on your Home Screen</h1><p>Tap the Share button in Safari, then <b>Add to Home Screen</b>. Open it from there to get timer alerts.</p></section>',
  ask: () => `<section class="tip"><h1>Turn on alerts</h1><p>Your phone will chime when time is up, even when it is locked.</p>${B('alerts', 'Turn on alerts', 'go')}</section>`,
  denied: () => '<section class="tip"><h1>Alerts are off</h1><p>Open iPhone Settings, tap Notifications, tap Task Manager, and allow notifications.</p></section>',
};
const fields = (n, m) => `<label for="name">Step</label><input id="name" name="name" autocomplete="off" required maxlength="80" value="${E(n)}">
<label for="min">Minutes</label><input id="min" name="min" type="number" inputmode="numeric" min="1" max="90" value="${m}" required>`;
const shade = (r) => `style="--c:${r.c};--t:${r.t}"`;

const views = {
  home() {
    const p = L.pick(S), s = L.getStep(S, p);
    const log = S.log.filter((l) => L.sameDay(l.at, Date.now()));
    return `<main><h1>Task Manager</h1>${tips[pushStatus()]?.() ?? ''}
<section class="next">${s ? `<p class="soft">Up next in ${E(L.getRoom(S, p.room).n)}</p><h2>${E(s.n)}</h2><p>${s.m} minutes</p>${B('pick', 'Start', 'go')}` : '<h2>Everything is done</h2>'}</section>
<p class="soft">Or pick a room</p>
${S.rooms.map((r) => { const d = r.steps.filter((s) => s.d).length; return `<button class="card" ${shade(r)} data-a="room" data-v="${r.id}"><svg viewBox="0 0 100 100" aria-hidden="true">${icon[r.i]}</svg><b>${E(r.n)}</b><span>${r.steps.length && d === r.steps.length ? 'All done' : `${d} of ${r.steps.length} done`}</span></button>`; }).join('')}
${S.notes.length ? `<h1>Saved for later</h1><ul>${S.notes.map((n, i) => `<li class="row"><span>${E(n)}</span>${B('clear', 'Clear', 'fit', i)}</li>`).join('')}</ul>` : ''}
${log.length ? `<h1>Done today</h1><ul>${log.map((l) => `<li>${E(l.n)}</li>`).join('')}</ul>` : ''}</main>`;
  },
  room() {
    const r = L.getRoom(S, ui.room);
    return `<main><div class="row">${B('home', 'Back', 'fit')}${B('edit', ui.edit ? 'Finish editing' : 'Edit steps', 'fit')}</div><h2>${E(r.n)}</h2>
<p class="soft">${ui.edit ? 'Tap a step to change it.' : 'Tap a step to start its timer.'}</p>
${r.steps.map((s) => (s.d
    ? `<button class="step d" data-a="${ui.edit ? 'change' : 'undo'}" data-v="${s.id}" aria-label="${E(s.n)}, done. Tap to ${ui.edit ? 'change' : 'undo'}"><i><svg viewBox="0 0 24 24" width="22" aria-hidden="true"><path d="m5 13 5 5 9-12"/></svg></i><span>${E(s.n)}</span></button>`
    : `<button class="step" data-a="${ui.edit ? 'change' : 'start'}" data-v="${s.id}"><i></i><span>${E(s.n)}</span><em>${s.m} min</em></button>`)).join('')}
${ui.edit ? `<form data-f="add"><h1>Add a step</h1>${fields('', 15)}<button class="go">Add step</button></form>` : ''}</main>`;
  },
  step() {
    const s = L.getStep(S, ui);
    return `<main><h2>Change this step</h2><form data-f="step">${fields(s.n, s.m)}<button class="go">Save</button></form>
${B('del', ui.sure ? 'Tap again to delete' : 'Delete step')}${B('cancel', 'Cancel')}</main>`;
  },
  focus() {
    const r = L.getRoom(S, S.cur.room), s = L.getStep(S, S.cur);
    return `<div id="focus" ${shade(r)}><div id="gone"></div><div><p>${E(r.n)}</p><h2>${E(s.n)}</h2><div id="clock" role="timer"></div>
${B('done', 'Done', 'go')}<div class="row">${B('pause', S.cur.run ? 'Pause' : 'Resume')}${B('stop', 'Stop')}</div>${B('side', 'I got sidetracked')}</div></div>`;
  },
  side() {
    return `<main><h2>What popped into your head?</h2><p class="soft">Save it for later. Your timer is paused.</p>
<form data-f="note"><label for="note">Your thought</label><input id="note" name="note" autocomplete="off" required maxlength="120"><button class="go">Save and go back</button></form>
${B('back', 'Go back without saving')}<p>You were doing: <b>${E(L.getStep(S, S.cur).n)}</b></p></main>`;
  },
  over() {
    const r = L.getRoom(S, S.over.room), s = L.getStep(S, S.over);
    return `<div id="focus" ${shade(r)}><div></div><div><p>${S.over.kind === 'done' ? 'Nice work. That one is done.' : S.over.until ? 'Time is up. Moving on.' : 'Time is up.'}</p><p>Next in ${E(r.n)}</p><h2>${E(s.n)}</h2><p>${s.m} minutes</p>
<div id="clock" class="${S.over.until ? '' : 'ask'}">${S.over.until ? '' : 'Still there?'}</div>${B('now', 'Start now', 'go')}${B('stop', 'Take a break')}</div></div>`;
  },
  all: () => `<main><h2>Every step is done</h2><p>The whole list is finished. Enjoy it.</p>${B('home', 'Go home', 'go')}</main>`,
};
const screen = () => (S.over ? 'over' : S.cur ? (ui.v === 'side' ? 'side' : 'focus') : ui.v);

let shown;
function draw() {
  const v = screen();
  app.innerHTML = (msg ? `<p role="status" class="next" style="margin:0;padding-top:calc(24px + var(--top))">${E(msg)}</p>` : '') + views[v]();
  if (v !== shown) scrollTo(0, 0);
  shown = v;
  paint();
}
function paint() {
  const clock = document.getElementById('clock'), now = Date.now();
  if (!clock) return;
  if (S.cur) {
    const left = L.remaining(S, now);
    clock.textContent = L.clock(left);
    document.getElementById('gone').style.height = `${Math.max(0, 100 - (left / S.cur.total) * 100)}%`;
  } else if (S.over?.until) clock.textContent = Math.max(0, Math.ceil((S.over.until - now) / 1000));
}
function tick() {
  const events = L.catchUp(S, Date.now());
  if (!events.length) return paint();
  save();
  // Stay quiet about things that happened while the phone was asleep: the alert already covered them.
  if (Date.now() - events.at(-1) < 3000) chime();
  draw();
}

app.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-a]');
  if (!b) return;
  L.catchUp(S, Date.now());
  // A tap that lands just as the timer changes screens should not act on the new one.
  if (screen() !== shown) { save(); return draw(); }
  msg = '';
  await act[b.dataset.a](b.dataset.v);
  save();
  draw();
});
app.addEventListener('submit', (e) => {
  e.preventDefault();
  msg = '';
  submit[e.target.dataset.f](e.target.elements);
  save();
  draw();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) { tick(); if (screen() === 'home') draw(); } });

L.catchUp(S, Date.now());
save();
draw();
setInterval(tick, 250);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.warn(e));
navigator.storage?.persist?.().catch(() => {});
