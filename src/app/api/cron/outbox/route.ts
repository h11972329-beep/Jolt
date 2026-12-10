import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { processOutbox } from "@/lib/notifications/deliver.server";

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
    return NextResponse.json(await processOutbox(100));
  } catch (e) {
    console.error("cron outbox", (e as Error).message);
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
}
