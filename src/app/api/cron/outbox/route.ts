import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { processOutbox } from "@/lib/notifications/deliver.server";
import { createAdminSupabase } from "@/lib/supabase/admin";

// Expire ended subscriptions and queue renewal reminders; never blocks sending.
async function sweepSubscriptions(): Promise<number | null> {
  try {
    const { data, error } = await createAdminSupabase().rpc("sweep_subscriptions");
    if (error) throw new Error(error.message);
    return typeof data === "number" ? data : null;
  } catch (e) {
    console.error("cron sweep_subscriptions", (e as Error).message);
    return null;
  }
}

// Cancel stale purchase orders and complete delivered, paid ones (72 h / 7 days); never blocks sending.
async function runOrderTimeouts(): Promise<{ cancelled: number; completed: number } | null> {
  try {
    const { data, error } = await createAdminSupabase().rpc("run_order_timeouts");
    if (error) throw new Error(error.message);
    return data && typeof data === "object" ? (data as { cancelled: number; completed: number }) : null;
  } catch (e) {
    console.error("cron run_order_timeouts", (e as Error).message);
    return null;
  }
}

// Scheduled sender for queued notifications (in-app push copies, email, SMS fallback).
// The scheduler calls it with `Authorization: Bearer $CRON_SECRET`.
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET ?? "";
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (secret.length < 16 || given.length !== want.length || !timingSafeEqual(given, want)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const swept = await sweepSubscriptions();
    const orders = await runOrderTimeouts();
    return NextResponse.json({ ...(await processOutbox(100)), swept, orders });
  } catch (e) {
    console.error("cron outbox", (e as Error).message);
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
}
