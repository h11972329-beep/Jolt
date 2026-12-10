vi.mock("server-only", () => ({}));
vi.mock("@/lib/flags.server", () => ({ getFlags: async () => ({}) }));
import { bookingPayModeFor } from "@/lib/payments/available";

const bank = { JOLT_BANK_IBAN: "SA0380000000608010167519", JOLT_BANK_BENEFICIARY: "Ali", JOLT_BANK_NAME: "بنك D360" };
const svc = { SUPABASE_SERVICE_ROLE_KEY: "svc" };

test("flag off means no online payment", () => {
  expect(bookingPayModeFor(false, { ...svc, ...bank, MOYASAR_SECRET_KEY: "sk_test_x" })).toBeNull();
});
test("Moyasar wins when configured, even with a bank set", () => {
  expect(bookingPayModeFor(true, { ...svc, ...bank, MOYASAR_SECRET_KEY: "sk_test_x" })).toBe("moyasar");
});
test("only the bank configured means bank transfer", () => {
  expect(bookingPayModeFor(true, { ...svc, ...bank })).toBe("bank_transfer");
});
test("a bank missing its beneficiary is not configured", () => {
  expect(bookingPayModeFor(true, { ...svc, ...bank, JOLT_BANK_BENEFICIARY: undefined })).toBeNull();
});
test("no service-role key means no online payment", () => {
  expect(bookingPayModeFor(true, { ...bank })).toBeNull();
});
