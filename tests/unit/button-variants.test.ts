import { expect, test } from "vitest";
import { buttonVariants } from "@/components/ui/button";

test("a display class passed to buttonVariants replaces the base inline-flex", () => {
  const classes = buttonVariants({ size: "sm", className: "hidden sm:inline-flex" }).split(" ");
  expect(classes).toContain("hidden");
  expect(classes).not.toContain("inline-flex");
  expect(classes).toContain("sm:inline-flex");
});
