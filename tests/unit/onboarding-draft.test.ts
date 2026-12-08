import { expect, test } from "vitest";
import { mergeDraft } from "@/lib/onboarding/draft";

const saved = { name: "قديم", city: "1" };

test("newer draft wins over saved values", () => {
  expect(mergeDraft(saved, { name: "جديد" }, "2026-12-08T10:00:00Z", "2026-12-08T11:00:00Z")).toEqual({ name: "جديد", city: "1" });
});
test("older draft is ignored", () => {
  expect(mergeDraft(saved, { name: "جديد" }, "2026-12-08T12:00:00Z", "2026-12-08T11:00:00Z")).toEqual(saved);
});
test("no draft", () => {
  expect(mergeDraft(saved, null, "2026-12-08T12:00:00Z", null)).toEqual(saved);
});
test("a draft wins when nothing has been saved yet (new property)", () => {
  expect(mergeDraft({}, { name: "جديد" }, "", "2026-12-08T11:00:00Z")).toEqual({ name: "جديد" });
});
