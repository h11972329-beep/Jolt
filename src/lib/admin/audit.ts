export type AuditChange = { key: string; from: unknown; to: unknown };

/** Arabic names of the audited tables. */
export const ENTITY_LABEL: Record<string, string> = {
  properties: "الشاليهات", bookings: "الحجوزات", feature_flags: "المفاتيح", users: "المستخدمون", user_roles: "الأدوار",
  complaints: "الشكاوى", commission_rules: "العمولات", payouts: "التحويلات", bank_accounts: "الحسابات البنكية", plans: "الباقات",
  subscriptions: "الاشتراكات", payments: "المدفوعات", refunds: "الاستردادات", service_providers: "الموردون", services: "الخدمات",
};

/** A value's JSON with object keys sorted, so equal values compare equal however their keys are ordered. */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canon(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

/** The fields an audited change touched: changed keys for an update (not updated_at), the filled side for an insert or delete. */
export function auditDiff(action: string, before: Record<string, unknown> | null, after: Record<string, unknown> | null): AuditChange[] {
  if (action === "INSERT" || !before) {
    return Object.entries(after ?? {}).filter(([, v]) => v !== null && v !== undefined).map(([key, to]) => ({ key, from: null, to }));
  }
  if (action === "DELETE" || !after) return Object.entries(before).map(([key, from]) => ({ key, from, to: null }));
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => k !== "updated_at");
  return keys.filter((k) => canon(before[k]) !== canon(after[k])).map((key) => ({ key, from: before[key] ?? null, to: after[key] ?? null }));
}
