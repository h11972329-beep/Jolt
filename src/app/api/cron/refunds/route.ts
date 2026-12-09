import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { runPendingRefunds } from "@/lib/payments/service.server";

// Scheduled sender for refunds the database queues on its own (expired approvals and orders, late payments):
// the scheduler calls it with `Authorization: Bearer $CRON_SECRET` (Vercel Cron sends this header itself).
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET ?? "";
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (secret.length < 16 || given.length !== want.length || !timingSafeEqual(given, want)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json(await runPendingRefunds());
  } catch (e) {
    console.error("cron refunds", (e as Error).message);
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
}
