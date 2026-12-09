import "server-only";
import { env, type Env } from "@/lib/env";
import { getFlags } from "@/lib/flags.server";

/** Online payment is offered only with the flag on and a configured gateway and service-role key. */
export function paymentsConfigured(flagOn: boolean, e: Pick<Env, "MOYASAR_SECRET_KEY" | "SUPABASE_SERVICE_ROLE_KEY">): boolean {
  return flagOn && Boolean(e.MOYASAR_SECRET_KEY) && Boolean(e.SUPABASE_SERVICE_ROLE_KEY);
}

export async function paymentsAvailable(): Promise<boolean> {
  const flags = await getFlags();
  return paymentsConfigured(flags.online_payments, env());
}
