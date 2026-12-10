vi.mock("server-only", () => ({}));
import { expect, test, vi } from "vitest";
import { vapidSubject } from "@/lib/notifications/adapters.server";

test("push is signed with the configured subject, the https site address, or not at all", () => {
  expect(vapidSubject("mailto:ops@example.com", "http://localhost:3000")).toBe("mailto:ops@example.com");
  expect(vapidSubject(undefined, "https://jolt.example")).toBe("https://jolt.example");
  expect(vapidSubject(undefined, "http://localhost:3000")).toBeNull();
});
