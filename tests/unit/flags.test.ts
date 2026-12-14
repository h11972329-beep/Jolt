import { describe, expect, test } from "vitest";
import { FLAG_DEFAULTS, flagsFromRows, primaryCta } from "@/lib/flags";

describe("flags", () => {
  test("defaults mirror the migration", () => {
    expect(FLAG_DEFAULTS).toEqual({
      public_marketing: false,
      owner_signup: true,
      stay_bookings: false,
      online_payments: false,
      services_marketplace: false,
      provider_signup: true,
      supplier_signup: true,
      supplier_product_prereview: true,
    });
  });

  test("rows override defaults, unknown keys ignored", () => {
    const f = flagsFromRows([
      { key: "public_marketing", enabled: true },
      { key: "provider_signup", enabled: false },
      { key: "made_up", enabled: true },
    ]);
    expect(f.public_marketing).toBe(true);
    expect(f.provider_signup).toBe(false);
    expect(f.owner_signup).toBe(true);
    expect("made_up" in f).toBe(false);
  });

  test("CTA is interest registration while public marketing is off", () => {
    expect(primaryCta(FLAG_DEFAULTS)).toEqual({ label: "سجّل اهتمامك", href: "/contact" });
  });

  test("CTA is subscription when public marketing is on", () => {
    expect(primaryCta({ ...FLAG_DEFAULTS, public_marketing: true })).toEqual({ label: "ابدأ اشتراكك", href: "/signup/owner" });
  });
});
