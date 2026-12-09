/** The payment gateway port (spec §8.2). Amounts are integer halalas. */

export type CreatePaymentInput = {
  amount: number;
  currency: "SAR";
  description: string;
  metadata: { payment_id: string };
  callbackUrl: string;
  successUrl: string;
  backUrl: string;
  expiresAt: Date;
};

/** The gateway's own view of one of our payments (for Moyasar: the invoice and its paid card payment). */
export type GatewayPayment = {
  id: string;
  /** paid_dead_invoice: a card charge inside an invoice the gateway calls dead — recorded and refunded, never used. */
  status: "paid" | "paid_dead_invoice" | "failed" | "pending";
  amount: number;
  currency: string;
  fee: number;
  cardPaymentId: string | null;
  refunded: number;
  metadata: Record<string, unknown>;
  raw: unknown;
};

export type GatewayRefund = { refundId: string | null; refundedTotal: number; raw: unknown };

export interface PaymentGateway {
  createPayment(input: CreatePaymentInput): Promise<{ id: string; redirectUrl: string }>;
  getPayment(id: string): Promise<GatewayPayment>;
  refund(cardPaymentId: string, amount: number): Promise<GatewayRefund>;
}

export class GatewayError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "GatewayError";
  }
}
