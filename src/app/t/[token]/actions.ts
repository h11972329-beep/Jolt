"use server";
import { redirect } from "next/navigation";
import { createPublicSupabase } from "@/lib/supabase/public";
import { orderErrorMessage } from "@/lib/orders/errors";
import { parseOrderRequest, type OrderState } from "@/lib/orders/schemas";

/** An extra service ordered from the booking link: the booking token stands for the guest's identity. */
export async function placeBookingOrder(bookingToken: string, _prev: OrderState, fd: FormData): Promise<OrderState> {
  const order = parseOrderRequest(fd);
  if (!order.ok) return { ok: false, errors: order.errors };
  const sb = createPublicSupabase();
  if (!sb) return { ok: false, message: "الخدمة غير متاحة الآن، حاول لاحقاً" };
  const { data, error } = await sb.rpc("create_service_order_booking", {
    p_booking_token: bookingToken, p_service: order.data.serviceId, p_at: order.data.at, p_method: order.data.method, p_notes: order.data.notes,
  });
  if (error) return { ok: false, message: orderErrorMessage(error.message) };
  const row = (data as { tracking_token: string }[] | null)?.[0];
  if (!row) return { ok: false, message: orderErrorMessage(null) };
  redirect(`/o/${row.tracking_token}`);
}
