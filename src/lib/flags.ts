/** Launch switches from `feature_flags` (0006). Defaults mirror the migration and are used when the DB is unreachable. */
export const FLAG_DEFAULTS = {
  public_marketing: false,
  owner_signup: true,
  stay_bookings: false,
  online_payments: false,
  services_marketplace: false,
  provider_signup: true,
  supplier_signup: true,
  supplier_product_prereview: true,
} as const satisfies Record<string, boolean>;

export type FlagKey = keyof typeof FLAG_DEFAULTS;
export type Flags = Record<FlagKey, boolean>;

const isFlagKey = (k: string): k is FlagKey => k in FLAG_DEFAULTS;

export function flagsFromRows(rows: { key: string; enabled: boolean }[]): Flags {
  const out: Flags = { ...FLAG_DEFAULTS };
  for (const r of rows) if (isFlagKey(r.key)) out[r.key] = r.enabled;
  return out;
}

/** The homepage's main call to action: public signup only once Jolt opens public marketing. */
export function primaryCta(flags: Flags): { label: string; href: string } {
  return flags.public_marketing
    ? { label: "ابدأ اشتراكك", href: "/signup/owner" }
    : { label: "سجّل اهتمامك", href: "/contact" };
}
