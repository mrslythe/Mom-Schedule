import assert from "node:assert/strict";
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
import webpush from "npm:web-push@3.6.7";
import { type Alert, handler, type Store } from "./core.ts";

const phone = createECDH("prime256v1");
phone.generateKeys();
const auth = randomBytes(16);
const subscription = {
  endpoint: "https://web.push.apple.com/abc",
  keys: { p256dh: phone.getPublicKey("base64url"), auth: auth.toString("base64url") },
};
const device = "11111111-2222-4333-8444-555555555555";

// What the phone does with a message (RFC 8291), to prove it can really be read.
function decrypt(b: Uint8Array) {
  const buf = Buffer.from(b), salt = buf.subarray(0, 16), n = buf[20], sender = buf.subarray(21, 21 + n), data = buf.subarray(21 + n);
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), phone.getPublicKey(), sender]);
  const ikm = Buffer.from(hkdfSync("sha256", phone.computeSecret(sender), auth, info, 32));
  const key = Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: aes128gcm\0", 16));
  const iv = Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: nonce\0", 12));
  const d = createDecipheriv("aes-128-gcm", key, iv);
  d.setAuthTag(data.subarray(-16));
  const plain = Buffer.concat([d.update(data.subarray(0, -16)), d.final()]);
  return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString());
}

function setup() {
  const keys = webpush.generateVAPIDKeys(), sent: { url: string; init: RequestInit }[] = [];
  let rows: Alert[] = [];
  const store: Store = {
    keys: () => Promise.resolve(keys),
    replace: (_d, a) => { rows = a; return Promise.resolve(); },
    takeDue: () => {
      const due = rows.filter((r) => Date.parse(r.fire_at) <= Date.now());
      rows = rows.filter((r) => !due.includes(r));
      return Promise.resolve(due);
    },
  };
  const post = ((url: string, init: RequestInit) => { sent.push({ url, init }); return Promise.resolve(new Response(null, { status: 201 })); }) as typeof fetch;
  const h = handler(store, "https://example.supabase.co", post);
  const call = (body: unknown) => h(new Request("http://x", { method: "POST", body: JSON.stringify(body) }));
  return { h, call, sent, keys, rows: () => rows, set: (r: Alert[]) => { rows = r; } };
}
const alert = (ms: number) => ({ title: "Time is up", body: "Next: Fold", in: ms });

Deno.test("sends due alerts now, keeps later ones, and the phone can read them", async () => {
  const t = setup();
  assert.equal((await t.call({ device, subscription, alerts: [alert(0), alert(60_000)] })).status, 200);
  assert.equal(t.sent.length, 1);
  assert.equal(t.rows().length, 1);
  assert.deepEqual(decrypt(t.sent[0].init.body as Uint8Array), { title: "Time is up", body: "Next: Fold" });
  assert.match(new Headers(t.sent[0].init.headers).get("authorization")!, /^vapid t=/);
});

Deno.test("an empty list cancels, and stale alerts stay silent", async () => {
  const t = setup();
  await t.call({ device, subscription, alerts: [alert(60_000)] });
  await t.call({ device, subscription, alerts: [] });
  assert.equal(t.rows().length, 0);
  t.set([{ subscription, title: "a", body: "b", fire_at: new Date(Date.now() - 3600_000).toISOString() }]);
  assert.deepEqual(await (await t.call({ due: true })).json(), { sent: 0 });
  assert.equal(t.sent.length, 0);
});

Deno.test("refuses other addresses and bad input", async () => {
  const t = setup();
  for (const endpoint of ["http://web.push.apple.com/a", "https://evil.com/a", "https://web.push.apple.com.evil.com/a", "https://web.push.apple.com:444/a", "https://169.254.169.254/", "x"]) {
    assert.equal((await t.call({ device, subscription: { ...subscription, endpoint }, alerts: [] })).status, 400, endpoint);
  }
  assert.equal((await t.call({ device: "1", subscription, alerts: [] })).status, 400);
  assert.equal((await t.call({ device, subscription, alerts: [alert(1e12)] })).status, 400);
  assert.equal((await t.call(null)).status, 400);
});

Deno.test("hands out only the public key", async () => {
  const t = setup();
  assert.deepEqual(await (await t.h(new Request("http://x"))).json(), { publicKey: t.keys.publicKey });
});
