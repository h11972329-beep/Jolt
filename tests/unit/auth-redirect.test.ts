import { expect, test } from "vitest";
import { safeNext } from "@/lib/auth/redirect";

test.each(["/owner", "/owner/bookings", "/provider", "/admin/flags?x=1"])("allows %j", (p) => {
  expect(safeNext(p)).toBe(p);
});

test.each([
  "https://evil.com", "//evil.com", "/\\evil.com", "/login", "/owner/../admin", "/ownerx", "/owner%2F..%2Fadmin",
  " /owner", "javascript:alert(1)", "", null, undefined,
])("rejects %j", (p) => {
  expect(safeNext(p)).toBeNull();
});

test("allows the password reset page (auth callback target)", () => {
  expect(safeNext("/reset-password")).toBe("/reset-password");
  expect(safeNext("/reset-passwordx")).toBeNull();
});
