import "server-only";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { siteUrl } from "@/lib/site-url";
import type { PaymentGateway } from "./gateway";
import { MoyasarGateway } from "./moyasar";

// The server's side of payments (spec §8.1–§8.2). The database decides everything (0023–0025); this module only
// talks to the gateway and reports the gateway's own answers back. `paid` comes only from confirm_payment with
// what the gateway returned for the attached invoice id (R2): redirects and callbacks merely trigger syncPayment.

export type Purpose = "booking" | "service_order";
export type SyncResult = "paid" | "failed" | "late_refund" | "mismatch" | "noop" | "pending";

export type PaymentRow = {
  id: string;
  gateway: string;
  gateway_payment_id: string | null;
  status: string;
  booking_token: string | null;
  order_token: string | null;
};

export type PendingRefund = {
  refund_id: string;
  payment_id: string;
  gateway: string;
  gateway_payment_id: string | null;
  card_payment_id: string | null;
  amount: number;
  payment_amount: number;
  already_refunded: number;
};

/** The database calls this module needs (service_role). */
export interface PaymentsDb {
  openPayment(purpose: Purpose, token: string): Promise<{ payment_id: string; amount: number; description: string; reference: string; expires_at: string }>;
  attachGatewayPayment(paymentId: string, gatewayId: string, isTest: boolean): Promise<void>;
  confirmPayment(paymentId: string, gatewayId: string, status: string, amount: number, currency: string, fee: number,
                 raw: unknown): Promise<string>;
  paymentById(id: string): Promise<PaymentRow | null>;
  paymentByGatewayId(gatewayId: string): Promise<PaymentRow | null>;
  pendingRefunds(paymentId?: string): Promise<PendingRefund[]>;
  markRefund(refundId: string, ok: boolean, gatewayRefundId: string | null, refundedTotal: number | null, raw: unknown): Promise<void>;
  paymentsOfTarget(purpose: Purpose, token: string): Promise<{ id: string; status: string; gateway_payment_id: string | null; created_at: string }[]>;
}

export type PaymentDeps = { db: PaymentsDb; gateway: PaymentGateway; testMode: boolean; baseUrl: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

/** PaymentsDb over the service-role Supabase client. */
export function supabasePaymentsDb(sb: ReturnType<typeof createAdminSupabase>): PaymentsDb {
  const SELECT = "id, gateway, gateway_payment_id, status, bookings(tracking_token), service_orders(tracking_token)";
  type Row = { id: string; gateway: string; gateway_payment_id: string | null; status: string;
               bookings: { tracking_token: string } | null; service_orders: { tracking_token: string } | null };
  const toRow = (r: Row | null): PaymentRow | null => r && {
    id: r.id, gateway: r.gateway, gateway_payment_id: r.gateway_payment_id, status: r.status,
    booking_token: r.bookings?.tracking_token ?? null, order_token: r.service_orders?.tracking_token ?? null,
  };
  return {
    async openPayment(purpose, token) {
      const { data, error } = await sb.rpc("open_payment", { p_purpose: purpose, p_token: token });
      fail(error);
      const row = (data as { payment_id: string; amount: number; description: string; reference: string; expires_at: string }[] | null)?.[0];
      if (!row) throw new Error("NOT_PAYABLE");
      return { ...row, amount: Number(row.amount) };
    },
    async attachGatewayPayment(paymentId, gatewayId, isTest) {
      const { error } = await sb.rpc("attach_gateway_payment", { p_payment: paymentId, p_gateway_id: gatewayId, p_is_test: isTest });
      fail(error);
    },
    async confirmPayment(paymentId, gatewayId, status, amount, currency, fee, raw) {
      const { data, error } = await sb.rpc("confirm_payment", {
        p_payment: paymentId, p_gateway_id: gatewayId, p_status: status, p_amount: amount, p_currency: currency, p_fee: fee, p_raw: raw,
      });
      fail(error);
      return String(data);
    },
    async paymentById(id) {
      const { data, error } = await sb.from("payments").select(SELECT).eq("id", id).maybeSingle();
      fail(error);
      return toRow(data as Row | null);
    },
    async paymentByGatewayId(gatewayId) {
      const { data, error } = await sb.from("payments").select(SELECT).eq("gateway", "moyasar").eq("gateway_payment_id", gatewayId).maybeSingle();
      fail(error);
      return toRow(data as Row | null);
    },
    async pendingRefunds(paymentId) {
      const { data, error } = await sb.rpc("pending_refunds", { p_payment: paymentId ?? null });
      fail(error);
      return ((data ?? []) as PendingRefund[]).map((r) => ({
        ...r, amount: Number(r.amount), payment_amount: Number(r.payment_amount), already_refunded: Number(r.already_refunded),
      }));
    },
    async markRefund(refundId, ok, gatewayRefundId, refundedTotal, raw) {
      const { error } = await sb.rpc("mark_refund", {
        p_refund: refundId, p_ok: ok, p_gateway_refund_id: gatewayRefundId, p_refunded_total: refundedTotal, p_raw: raw,
      });
      fail(error);
    },
    async paymentsOfTarget(purpose, token) {
      const target = purpose === "booking" ? "bookings" : "service_orders";
      const { data, error } = await sb.from("payments")
        .select(`id, status, gateway_payment_id, created_at, ${target}!inner(tracking_token)`)
        .eq("gateway", "moyasar").eq(`${target}.tracking_token`, token);
      fail(error);
      return ((data ?? []) as { id: string; status: string; gateway_payment_id: string | null; created_at: string }[])
        .map(({ id, status, gateway_payment_id, created_at }) => ({ id, status, gateway_payment_id, created_at }));
    },
  };
}

/** Production dependencies: the service-role client, Moyasar with the secret key, and the site's origin. */
export function defaultDeps(): PaymentDeps {
  const key = env().MOYASAR_SECRET_KEY;
  if (!key) throw new Error("MOYASAR_SECRET_KEY is not configured");
  return { db: supabasePaymentsDb(createAdminSupabase()), gateway: new MoyasarGateway(key), testMode: key.startsWith("sk_test_"), baseUrl: siteUrl() };
}

const PAY_ERRORS: Record<string, string> = {
  NOT_PAYABLE: "انتهت مهلة الدفع أو تم الدفع مسبقاً. حدّث الصفحة لمعرفة حالة طلبك.",
};
const PAY_FAILED = "تعذّر بدء الدفع الآن، حاول مرة أخرى بعد قليل.";

/** Opens a payment attempt, creates the hosted invoice and attaches it; returns where to send the payer. */
export async function startPayment(purpose: Purpose, token: string, deps?: PaymentDeps): Promise<{ redirectUrl: string } | { error: string }> {
  let d: PaymentDeps;
  try {
    d = deps ?? defaultDeps();
  } catch {
    return { error: PAY_FAILED };
  }
  let opened: Awaited<ReturnType<PaymentsDb["openPayment"]>>;
  try {
    opened = await d.db.openPayment(purpose, token);
  } catch (e) {
    const code = Object.keys(PAY_ERRORS).find((k) => String((e as Error).message).includes(k));
    return { error: code ? PAY_ERRORS[code] : PAY_FAILED };
  }
  try {
    const back = `${d.baseUrl}/pay/return?p=${opened.payment_id}`;
    const invoice = await d.gateway.createPayment({
      amount: opened.amount, currency: "SAR", description: opened.description, metadata: { payment_id: opened.payment_id },
      callbackUrl: `${d.baseUrl}/api/payments/moyasar`, successUrl: back, backUrl: back,
      expiresAt: new Date(opened.expires_at), // the invoice dies with the hold, never after it
    });
    await d.db.attachGatewayPayment(opened.payment_id, invoice.id, d.testMode);
    return { redirectUrl: invoice.redirectUrl };
  } catch (e) {
    console.error("startPayment", (e as Error).message);
    return { error: PAY_FAILED };
  }
}

/** Asks the gateway about one payment by its invoice id and reports the answer; then sends that payment's refunds. */
export async function syncPayment(paymentId: string, deps?: PaymentDeps): Promise<SyncResult> {
  const d = deps ?? defaultDeps();
  const p = await d.db.paymentById(paymentId);
  if (!p || p.gateway !== "moyasar" || !p.gateway_payment_id) return "noop";
  let result: SyncResult = "noop";
  if (p.status === "initiated") {
    const g = await d.gateway.getPayment(p.gateway_payment_id);
    if (g.id !== p.gateway_payment_id || g.metadata.payment_id !== p.id) {
      console.error("syncPayment: invoice does not belong to payment", p.id);
      return "noop";
    }
    if (g.status === "pending") return "pending";
    try {
      result = (await d.db.confirmPayment(p.id, g.id, g.status, g.amount, g.currency, g.fee,
        { invoice: g.raw, card_payment_id: g.cardPaymentId })) as SyncResult;
    } catch (e) {
      console.error("syncPayment: confirm refused", p.id, (e as Error).message);
      return "noop";
    }
  }
  await runPendingRefunds(p.id, d);
  return result;
}

/** Sends pending refunds (all, or one payment's). The gateway's refunded total is read first, so a refund that
 *  went through after a timeout is recorded, not sent again (R4). */
export async function runPendingRefunds(paymentId?: string, deps?: PaymentDeps): Promise<{ sent: number; failed: number }> {
  const d = deps ?? defaultDeps();
  const out = { sent: 0, failed: 0 };
  for (const r of await d.db.pendingRefunds(paymentId)) {
    try {
      if (!r.card_payment_id || !r.gateway_payment_id) throw new Error("NO_CARD_PAYMENT");
      const current = await d.gateway.getPayment(r.gateway_payment_id);
      if (current.refunded >= r.already_refunded + r.amount) {
        await d.db.markRefund(r.refund_id, true, null, current.refunded, { already_refunded: true, refunded: current.refunded });
      } else {
        const res = await d.gateway.refund(r.card_payment_id, r.amount);
        await d.db.markRefund(r.refund_id, true, res.refundId, res.refundedTotal, res.raw);
      }
      out.sent++;
    } catch (e) {
      out.failed++;
      await d.db.markRefund(r.refund_id, false, null, null, { error: (e as Error).message }).catch(() => undefined);
    }
  }
  return out;
}

/** The tracking page for a payment's booking or order (for the return redirect), or null. */
export async function targetPathOf(paymentId: string, deps?: PaymentDeps): Promise<string | null> {
  if (!UUID.test(paymentId)) return null;
  const d = deps ?? defaultDeps();
  const p = await d.db.paymentById(paymentId);
  if (p?.booking_token) return `/t/${p.booking_token}`;
  if (p?.order_token) return `/o/${p.order_token}`;
  return null;
}

/** On a guest page load: confirm attempts the payer may have finished (older than 10 s, so the redirect and callback
 *  go first) and send any refunds of paid payments. A no-op without a configured gateway; never throws. */
export async function refreshTarget(purpose: Purpose, token: string, deps?: PaymentDeps): Promise<void> {
  if (!/^[0-9a-f]{48}$/.test(token)) return;
  let d: PaymentDeps;
  try {
    d = deps ?? defaultDeps();
  } catch {
    return;
  }
  try {
    for (const p of await d.db.paymentsOfTarget(purpose, token)) {
      if (p.status === "initiated") {
        if (p.gateway_payment_id && Date.now() - Date.parse(p.created_at) > 10_000) await syncPayment(p.id, d);
      } else if (p.status !== "failed") {
        await runPendingRefunds(p.id, d);
      }
    }
  } catch (e) {
    console.error("refreshTarget", (e as Error).message);
  }
}
