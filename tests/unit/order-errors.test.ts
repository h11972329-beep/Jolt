import { orderErrorMessage } from "@/lib/orders/errors";

const FALLBACK = "حدث خطأ غير متوقع، حاول مرة أخرى";
const CODES = ["SERVICES_CLOSED", "SERVICE_UNAVAILABLE", "NO_COMMISSION_RULE", "ONLINE_UNAVAILABLE", "METHOD_INVALID", "CASH_NOT_ACCEPTED",
  "TIME_INVALID", "NOT_AVAILABLE_AT_TIME", "TOO_MANY_ORDERS", "NOTES_TOO_LONG", "NOTE_TOO_LONG", "MESSAGE_INVALID", "ORDER_CLOSED",
  "MESSAGE_RATE_LIMIT", "BAD_TRANSITION", "NOT_FOUND", "EXPIRED", "OTP_INVALID", "OTP_EXPIRED", "OTP_LOCKED", "OTP_RATE_LIMIT",
  "PHONE_INVALID", "NAME_INVALID"];

test("every database code has its own Arabic message, found inside a longer error", () => {
  for (const code of CODES) expect(orderErrorMessage(`ERROR: ${code}`), code).not.toBe(FALLBACK);
  expect(orderErrorMessage("EXPIRED")).toBe("انتهت مهلة الرد على هذا الطلب");
  expect(orderErrorMessage("SERVICE_UNAVAILABLE")).not.toBe(orderErrorMessage("SERVICES_CLOSED"));
  expect(orderErrorMessage(undefined)).toBe(FALLBACK);
});
