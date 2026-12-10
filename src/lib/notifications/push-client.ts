"use client";
import type { PushKeys } from "@/app/notifications/actions";

const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

/** True where this browser can receive Web Push from Jolt (a worker is registered on dashboards in production). */
export async function pushAvailable(): Promise<boolean> {
  if (!VAPID || typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return false;
  if (Notification.permission === "denied") return false;
  return Boolean(await navigator.serviceWorker.getRegistration());
}

function keysOf(sub: PushSubscription): PushKeys | null {
  const json = sub.toJSON();
  return json.endpoint && json.keys?.p256dh && json.keys?.auth ? { endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth } : null;
}

/** This browser's existing push subscription, if any. */
export async function currentPushKeys(): Promise<PushKeys | null> {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub ? keysOf(sub) : null;
}

/** On sign-out: the endpoint dies, and the sender drops it at its next 410. Fire-and-forget. */
export function forgetPush(): void {
  try {
    navigator.serviceWorker?.getRegistration?.()
      .then((reg) => reg?.pushManager.getSubscription())
      .then((sub) => sub?.unsubscribe())
      .catch(() => {});
  } catch {}
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Asks permission (from a tap) and subscribes; null when refused. */
export async function subscribePush(): Promise<PushKeys | null> {
  if (!(await pushAvailable())) return null;
  if ((await Notification.requestPermission()) !== "granted") return null;
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription())
    ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID) }));
  return keysOf(sub);
}
