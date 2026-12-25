// Keeps the notification service in step with the timer, so alerts arrive even when the phone is locked.
import { PUSH_URL } from './config.js';

const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// What to ask her for on the home screen: 'install' | 'ask' | 'denied' | 'on' | 'none'
export function pushStatus() {
  if (ios && !installed) return 'install';
  if (!PUSH_URL || !supported) return 'none';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && localStorage.getItem('push') ? 'on' : 'ask';
}

function device() {
  let id = localStorage.getItem('device');
  if (!id) localStorage.setItem('device', id = crypto.randomUUID());
  return id;
}
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function subscription() {
  const reg = await navigator.serviceWorker.ready;
  const have = await reg.pushManager.getSubscription();
  if (have) return have;
  const res = await fetch(PUSH_URL);
  if (!res.ok) throw new Error(`Alert service answered ${res.status}`);
  const { publicKey } = await res.json();
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey) });
}

// Must be called from a tap.
export async function turnOn() {
  if (await Notification.requestPermission() !== 'granted') return false;
  await subscription();
  localStorage.setItem('push', '1');
  await send([{ at: Date.now(), title: 'Alerts are on', body: 'This is how your timer will reach you.' }]);
  return true;
}

async function send(alerts) {
  const res = await fetch(PUSH_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    // Send delays, not clock times, so a phone with a wrong clock still gets alerts on time.
    body: JSON.stringify({ device: device(), subscription: await subscription(), alerts: alerts.map(({ at, ...a }) => ({ ...a, in: Math.max(0, at - Date.now()) })) }),
  });
  if (!res.ok) throw new Error(`Alert service answered ${res.status}`);
}

// Requests go out one at a time and only the newest matters, so an old timer can never overwrite a new one.
let want, busy = false;
export async function sync(alerts) {
  if (pushStatus() !== 'on') return;
  want = alerts;
  if (busy) return;
  busy = true;
  for (let tries = 0; want && tries < 4;) {
    const now = want;
    want = null;
    try { await send(now); tries = 0; } catch (e) {
      console.warn(e);
      want ??= now;
      await new Promise((r) => setTimeout(r, 1500 * ++tries));
    }
  }
  busy = false;
}
