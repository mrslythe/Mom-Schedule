import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";
import { handler, type Keys, type Store } from "./core.ts";

const url = Deno.env.get("SUPABASE_URL")!;
const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
let cached: Keys | undefined;

const store: Store = {
  // The signing keys are made once, on first use, and never leave the database.
  async keys() {
    if (cached) return cached;
    const read = async () => {
      const { data, error } = await db.from("mom_push_keys").select("public_key, private_key").maybeSingle();
      if (error) throw error;
      return data && { publicKey: data.public_key, privateKey: data.private_key };
    };
    let k = await read();
    if (!k) {
      const n = webpush.generateVAPIDKeys();
      const { error } = await db.from("mom_push_keys").upsert({ id: 1, public_key: n.publicKey, private_key: n.privateKey }, { ignoreDuplicates: true });
      if (error) throw error;
      k = await read();
    }
    return cached = k!;
  },
  async replace(device, alerts) {
    const { error } = await db.rpc("mom_push_replace", { p_device: device, p_alerts: alerts });
    if (error) throw error;
  },
  async takeDue() {
    const { data, error } = await db.rpc("mom_push_take_due");
    if (error) throw error;
    return data;
  },
};

// Push services want a contact address for the sender; the project's own URL avoids sharing an email.
Deno.serve(handler(store, url));
