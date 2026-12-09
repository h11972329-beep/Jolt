"use server";
import { redirect } from "next/navigation";
import { startPayment } from "@/lib/payments/service.server";
import type { PayState } from "@/components/payments/payment-card";

/** «ادفع الآن» for an order waiting for online payment. */
export async function payOrder(token: string): Promise<PayState> {
  const pay = await startPayment("service_order", token);
  if ("redirectUrl" in pay) redirect(pay.redirectUrl);
  return { ok: false, message: pay.error };
}
