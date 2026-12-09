import { GatewayError, type CreatePaymentInput, type GatewayPayment, type GatewayRefund, type PaymentGateway } from "./gateway";

const BASE = "https://api.moyasar.com/v1";
const PAID = new Set(["paid", "captured", "refunded"]);
const DEAD_INVOICE = new Set(["failed", "expired", "canceled", "voided"]);

type MoyasarPayment = { id: string; status: string; amount?: number; fee?: number; refunded?: number; currency?: string;
  source?: { refund_reference?: string | null } | null };
type MoyasarInvoice = {
  id: string; status: string; amount: number; currency: string; url?: string;
  metadata?: Record<string, unknown> | null; payments?: MoyasarPayment[] | null;
};

/** Moyasar REST v1 through its hosted invoice page (R1): HTTP Basic with the secret key, 15 s timeout. */
export class MoyasarGateway implements PaymentGateway {
  constructor(private readonly secretKey: string, private readonly fetchImpl: typeof fetch = fetch) {}

  private async call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const res = await this.fetchImpl(`${BASE}${path}`, {
      method,
      headers: {
        authorization: `Basic ${Buffer.from(`${this.secretKey}:`).toString("base64")}`,
        accept: "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    const text = await res.text();
    let json: unknown = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    if (!res.ok) {
      const message = (json as { message?: unknown } | null)?.message;
      throw new GatewayError(typeof message === "string" && message ? message : `HTTP ${res.status}`, res.status);
    }
    return json as T;
  }

  async createPayment(i: CreatePaymentInput): Promise<{ id: string; redirectUrl: string }> {
    const inv = await this.call<MoyasarInvoice>("POST", "/invoices", {
      amount: i.amount, currency: i.currency, description: i.description, metadata: i.metadata,
      callback_url: i.callbackUrl, success_url: i.successUrl, back_url: i.backUrl, expired_at: i.expiresAt.toISOString(),
    });
    if (!inv?.id || !inv.url) throw new GatewayError("Invoice without id or url");
    return { id: inv.id, redirectUrl: inv.url };
  }

  /** The invoice by id. Paid when one of its card payments is paid (or captured, or since refunded); failed only when
   *  the invoice itself is dead — a failed attempt on a live invoice can still be retried by the payer. */
  async getPayment(id: string): Promise<GatewayPayment> {
    const inv = await this.call<MoyasarInvoice>("GET", `/invoices/${encodeURIComponent(id)}`);
    const paid = (inv.payments ?? []).find((p) => PAID.has(p.status)) ?? null;
    return {
      id: inv.id,
      status: paid ? (DEAD_INVOICE.has(inv.status) ? "paid_dead_invoice" : "paid") : DEAD_INVOICE.has(inv.status) ? "failed" : "pending",
      amount: paid?.amount ?? inv.amount,
      currency: paid?.currency ?? inv.currency,
      fee: paid?.fee ?? 0,
      cardPaymentId: paid?.id ?? null,
      refunded: paid?.refunded ?? 0,
      metadata: inv.metadata ?? {},
      raw: inv,
    };
  }

  async refund(cardPaymentId: string, amount: number): Promise<GatewayRefund> {
    const p = await this.call<MoyasarPayment>("POST", `/payments/${encodeURIComponent(cardPaymentId)}/refund`, { amount });
    // Moyasar answers with the card payment; the acquirer's reference for the refund is its source.refund_reference.
    return { refundId: p?.source?.refund_reference || null, refundedTotal: p?.refunded ?? amount, raw: p };
  }
}
