import { GatewayError, type PaymentGateway } from "./gateway";

/** Manual payments (R12) start in the admin's RPC and are refunded by the admin with a bank reference. */
export const manualGateway: PaymentGateway = {
  async createPayment() { throw new GatewayError("MANUAL_PAYMENTS_ARE_RECORDED_BY_ADMIN"); },
  async getPayment() { throw new GatewayError("MANUAL_PAYMENTS_ARE_RECORDED_BY_ADMIN"); },
  async refund() { throw new GatewayError("MANUAL_REFUNDS_ARE_RECORDED_BY_ADMIN"); },
};
