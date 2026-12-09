import { expect, test } from "vitest";
import { bookingUrl, servicesUrl, shareText, whatsappShareUrl } from "@/lib/share/links";

test("booking and services URLs", () => {
  expect(bookingUrl("https://jolt.sa/", "rose")).toBe("https://jolt.sa/c/rose");
  expect(servicesUrl("https://jolt.sa", "rose")).toBe("https://jolt.sa/c/rose/services");
});
test("WhatsApp link encodes Arabic and ampersands", () => {
  const url = whatsappShareUrl(shareText("شاليه الورد & المسبح", "https://jolt.sa/c/rose"));
  expect(url.startsWith("https://wa.me/?text=")).toBe(true);
  expect(decodeURIComponent(url.slice("https://wa.me/?text=".length))).toBe("احجز في شاليه الورد & المسبح مباشرة من هنا: https://jolt.sa/c/rose");
  expect(url).not.toContain("&");
});
