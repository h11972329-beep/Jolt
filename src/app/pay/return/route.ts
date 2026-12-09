import { NextResponse, type NextRequest } from "next/server";
import { defaultDeps, syncPayment, targetPathOf } from "@/lib/payments/service.server";

// Where Moyasar sends the payer back (success_url and back_url). The query's status is ignored (R2): we sync the
// payment with Moyasar by id, then show the booking or order page.
export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("p") ?? "";
  let path: string | null = null;
  try {
    const deps = defaultDeps();
    path = await targetPathOf(id, deps);
    if (path) await syncPayment(id, deps);
  } catch (e) {
    console.error("pay return", (e as Error).message);
  }
  return NextResponse.redirect(new URL(path ? `${path}?paid=1` : "/", request.nextUrl.origin));
}
