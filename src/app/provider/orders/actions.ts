"use server";
import { revalidatePath } from "next/cache";
import { createServerSupabase } from "@/lib/supabase/server";
import { orderErrorMessage } from "@/lib/orders/errors";
import { parseMessage } from "@/lib/orders/schemas";
import { runPendingRefunds } from "@/lib/payments/service.server";

export type OrderAction = "accept" | "reject" | "on_the_way" | "arrived" | "complete";
type Result = { ok: boolean; message?: string };
const ACTIONS: OrderAction[] = ["accept", "reject", "on_the_way", "arrived", "complete"];

/** The provider's move on their own order (provider_order_action checks ownership, state and the 15 minutes). */
export async function actOnOrder(orderId: string, action: OrderAction, note?: string): Promise<Result> {
  if (!ACTIONS.includes(action)) return { ok: false, message: orderErrorMessage("BAD_TRANSITION") };
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("provider_order_action", { p_order: orderId, p_action: action, p_note: note?.trim() || null });
  revalidatePath("/provider/orders");
  revalidatePath(`/provider/orders/${orderId}`);
  revalidatePath("/provider");
  if (error) return { ok: false, message: orderErrorMessage(error.message) };
  if (data === "EXPIRED") return { ok: false, message: orderErrorMessage("EXPIRED") };
  // A rejection of a paid order queues a refund: send it now (errors wait for the next run).
  if (action === "reject") await runPendingRefunds().catch(() => undefined);
  return { ok: true };
}

export async function sendProviderMessage(orderId: string, body: string): Promise<Result> {
  const m = parseMessage(body);
  if (!m.ok) return { ok: false, message: m.error };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("provider_send_message", { p_order: orderId, p_body: m.body });
  if (error) return { ok: false, message: orderErrorMessage(error.message) };
  revalidatePath(`/provider/orders/${orderId}`);
  return { ok: true };
}
