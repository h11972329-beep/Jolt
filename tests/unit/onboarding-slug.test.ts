import { expect, test } from "vitest";
import { slugError, suggestSlug } from "@/lib/onboarding/slug";

test("slugError", () => {
  expect(slugError("rose-villa-2")).toBeNull();
  expect(slugError("Chalet One")).toBe("استخدم حروفاً إنجليزية صغيرة وأرقاماً وشرطات فقط");
  expect(slugError("rose--villa")).toBe("استخدم حروفاً إنجليزية صغيرة وأرقاماً وشرطات فقط");
  expect(slugError("ab")).toBe("الرابط قصير جداً");
  expect(slugError("a".repeat(61))).toBe("الرابط طويل جداً");
});

test("suggestSlug", () => {
  expect(suggestSlug("شاليه الورد", () => "k7p2qx")).toBe("chalet-k7p2qx");
  expect(suggestSlug("Rose Villa", () => "x")).toBe("rose-villa");
  expect(suggestSlug("استراحة VIP", () => "x")).toBe("vip");
  expect(suggestSlug("A", () => "abc123")).toBe("chalet-abc123");
  expect(slugError(suggestSlug("شاليه"))).toBeNull();
});
