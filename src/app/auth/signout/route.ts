import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";

/** Signs the current session out and goes to /login (with the suspended notice when asked). Fixed targets only. */
export async function GET(request: NextRequest) {
  const sb = await createServerSupabase();
  await sb.auth.signOut();
  const target = request.nextUrl.searchParams.get("reason") === "suspended" ? "/login?error=suspended" : "/login";
  return NextResponse.redirect(new URL(target, request.url));
}
