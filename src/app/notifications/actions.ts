"use server";
import { createServerSupabase } from "@/lib/supabase/server";

export type PushKeys = { endpoint: string; p256dh: string; auth: string };
type Result = { ok: boolean };

const valid = (k: PushKeys) =>
  typeof k?.endpoint === "string" && /^https:\/\//.test(k.endpoint) && k.endpoint.length <= 2048
  && typeof k.p256dh === "string" && k.p256dh.length > 0 && k.p256dh.length <= 256
  && typeof k.auth === "string" && k.auth.length > 0 && k.auth.length <= 128;

async function signedIn() {
  const sb = await createServerSupabase();
  const { data } = await sb.auth.getUser();
  return data.user ? { sb, userId: data.user.id } : null;
}

export async function markAllRead(): Promise<Result> {
  const s = await signedIn();
  if (!s) return { ok: false };
  const { error } = await s.sb.rpc("mark_notifications_read");
  return { ok: !error };
}

/** This browser's push endpoint, for the signed-in person (an endpoint moves to whoever signs in on it). */
export async function saveSubscription(keys: PushKeys): Promise<Result> {
  const s = await signedIn();
  if (!s || !valid(keys)) return { ok: false };
  await s.sb.from("push_subscriptions").delete().eq("endpoint", keys.endpoint);
  const { error } = await s.sb.from("push_subscriptions").insert({ user_id: s.userId, endpoint: keys.endpoint, p256dh: keys.p256dh, auth: keys.auth });
  return { ok: !error };
}

export async function removeSubscription(endpoint: string): Promise<Result> {
  const s = await signedIn();
  if (!s || typeof endpoint !== "string") return { ok: false };
  const { error } = await s.sb.from("push_subscriptions").delete().eq("endpoint", endpoint);
  return { ok: !error };
}
