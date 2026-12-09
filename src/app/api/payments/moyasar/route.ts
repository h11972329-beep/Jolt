import { NextResponse, type NextRequest } from "next/server";
import { defaultDeps, syncPayment } from "@/lib/payments/service.server";

// Moyasar's callback POST. The body is untrusted (R2): only its invoice id is read, to find our payment and ask
// Moyasar directly by id. Always answers 200 so Moyasar does not retry forever on our own failures.
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
    const id = typeof body?.id === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(body.id) ? body.id : null;
    if (id) {
      const deps = defaultDeps();
      const payment = await deps.db.paymentByGatewayId(id);
      if (payment) await syncPayment(payment.id, deps);
    }
  } catch (e) {
    console.error("moyasar callback", (e as Error).message);
  }
  return NextResponse.json({ ok: true });
}
