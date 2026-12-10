import "server-only";
import { env, type Env } from "@/lib/env";
import { getFlags } from "@/lib/flags.server";

/** Online payment is offered only with the flag on and a configured gateway and service-role key. Orders pay online
 *  only through Moyasar, so this stays Moyasar-only while stays may also be paid by bank transfer. */
export function paymentsConfigured(flagOn: boolean, e: Pick<Env, "MOYASAR_SECRET_KEY" | "SUPABASE_SERVICE_ROLE_KEY">): boolean {
  return flagOn && Boolean(e.MOYASAR_SECRET_KEY) && Boolean(e.SUPABASE_SERVICE_ROLE_KEY);
}

export async function paymentsAvailable(): Promise<boolean> {
  const flags = await getFlags();
  return paymentsConfigured(flags.online_payments, env());
}

export type BookingPayMode = "moyasar" | "bank_transfer" | null;
type ModeEnv = Pick<Env, "MOYASAR_SECRET_KEY" | "SUPABASE_SERVICE_ROLE_KEY" | "JOLT_BANK_IBAN" | "JOLT_BANK_BENEFICIARY" | "JOLT_BANK_NAME">;

/** How a stay is paid online: Moyasar when configured, else bank transfer when Jolt's account is configured. */
export function bookingPayModeFor(flagOn: boolean, e: Partial<ModeEnv>): BookingPayMode {
  if (!flagOn || !e.SUPABASE_SERVICE_ROLE_KEY) return null;
  if (e.MOYASAR_SECRET_KEY) return "moyasar";
  if (e.JOLT_BANK_IBAN && e.JOLT_BANK_BENEFICIARY && e.JOLT_BANK_NAME) return "bank_transfer";
  return null;
}

export async function bookingPayMode(): Promise<BookingPayMode> {
  const flags = await getFlags();
  return bookingPayModeFor(flags.online_payments, env());
}

export type JoltBank = { iban: string; beneficiary: string; bankName: string };

/** Jolt's account as shown to a guest paying by transfer, or null when not configured. */
export function joltBank(): JoltBank | null {
  const e = env();
  if (!e.JOLT_BANK_IBAN || !e.JOLT_BANK_BENEFICIARY || !e.JOLT_BANK_NAME) return null;
  return { iban: e.JOLT_BANK_IBAN, beneficiary: e.JOLT_BANK_BENEFICIARY, bankName: e.JOLT_BANK_NAME };
}
