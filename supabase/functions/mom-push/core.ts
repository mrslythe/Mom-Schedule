// Request handling for the notification service, kept apart from the database so it can be tested.
import webpush from "npm:web-push@3.6.7";

export type Alert = { subscription: webpush.PushSubscription; title: string; body: string; fire_at: string };
export type Keys = { publicKey: string; privateKey: string };
export interface Store {
  keys(): Promise<Keys>;
  replace(device: string, alerts: Alert[]): Promise<void>;
  takeDue(): Promise<Alert[]>; // removes and returns alerts whose time has come
}

// Only real browser push services, so nobody can point this at another address.
const HOSTS = /^(web\.push\.apple\.com|([\w-]+\.)*push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[\w-]+\.notify\.windows\.com)$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET, POST, OPTIONS" };
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });
const text = (x: unknown, max: number) => typeof x === "string" && x.length <= max;

// deno-lint-ignore no-explicit-any
function parse(b: any): { device: string; alerts: Alert[] } | null {
  const s = b?.subscription;
  if (!UUID.test(b?.device) || !Array.isArray(b.alerts) || b.alerts.length > 10) return null;
  try {
    const u = new URL(s.endpoint);
    if (u.protocol !== "https:" || u.port || !HOSTS.test(u.hostname) || !text(s.endpoint, 1000)) return null;
  } catch { return null; }
  if (!text(s.keys?.p256dh, 200) || !text(s.keys?.auth, 100)) return null;
  const alerts: Alert[] = [];
  for (const a of b.alerts) {
    if (!text(a?.title, 80) || !text(a?.body, 200) || !(a.in >= 0 && a.in <= 6 * 3600_000)) return null;
    alerts.push({
      subscription: { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } },
      title: a.title, body: a.body, fire_at: new Date(Date.now() + a.in).toISOString(),
    });
  }
  return { device: b.device, alerts };
}

export async function sendDue(store: Store, contact: string, post = fetch) {
  const due = await store.takeDue();
  if (!due.length) return 0;
  const vapidKeys = await store.keys();
  const results = await Promise.allSettled(due.map(async (a) => {
    // Better silent than a stale "time is up" from long ago.
    if (Date.now() - Date.parse(a.fire_at) > 5 * 60_000) return false;
    const r = webpush.generateRequestDetails(a.subscription, JSON.stringify({ title: a.title, body: a.body }), {
      vapidDetails: { subject: contact, ...vapidKeys }, TTL: 300, urgency: "high",
    });
    const res = await post(r.endpoint, { method: "POST", headers: r.headers as HeadersInit, body: new Uint8Array(r.body as Uint8Array) });
    await res.body?.cancel();
    if (!res.ok) throw new Error(`push service answered ${res.status}`);
    return true;
  }));
  for (const r of results) if (r.status === "rejected") console.error(String(r.reason));
  return results.filter((r) => r.status === "fulfilled" && r.value).length;
}

export const handler = (store: Store, contact: string, post = fetch) => async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    if (req.method === "GET") return reply({ publicKey: (await store.keys()).publicKey });
    if (req.method !== "POST") return reply({ error: "Not allowed" }, 405);
    const raw = await req.text();
    if (raw.length > 10_000) return reply({ error: "Too large" }, 413);
    let body;
    try { body = JSON.parse(raw); } catch { return reply({ error: "Bad request" }, 400); }
    // The database clock calls this when something is due. It is harmless for anyone else to call.
    if (body?.due) return reply({ sent: await sendDue(store, contact, post) });
    const p = parse(body);
    if (!p) return reply({ error: "Bad request" }, 400);
    await store.replace(p.device, p.alerts);
    await sendDue(store, contact, post); // anything due right now, such as the test alert
    return reply({ ok: true });
  } catch (e) {
    console.error(e);
    return reply({ error: "Something went wrong" }, 500);
  }
};
