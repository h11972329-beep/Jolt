export type SupplierStatus = "draft" | "pending_review" | "approved" | "returned" | "suspended";
export type SupplierMissing = "profile" | "areas" | "terms";

export const SUPPLIER_STEPS = [
  { key: "profile", title: "بيانات المنشأة" },
  { key: "areas", title: "المدن والتوصيل" },
  { key: "terms", title: "الشروط الافتراضية" },
] as const;
export type SupplierStepKey = (typeof SUPPLIER_STEPS)[number]["key"];

/** The store can be edited in the wizard unless it waits for review or has been approved (then settings is used). */
export const canUseWizard = (status: SupplierStatus | null) => status === null || status === "draft" || status === "returned";

export type ChecklistItem = { label: string; done: boolean; href: string };
/** The home checklist. Mirrors supplier_missing() (0038) plus the first product and first publish. */
export function supplierChecklist(s: { hasStore: boolean; missing: string[]; products: number; published: number }): ChecklistItem[] {
  const has = (k: SupplierMissing) => s.hasStore && !s.missing.includes(k);
  return [
    { label: "بيانات المنشأة", done: s.hasStore, href: "/supplier/onboarding/profile" },
    { label: "المدن والتوصيل", done: has("areas"), href: "/supplier/onboarding/areas" },
    { label: "الشروط الافتراضية", done: has("terms"), href: "/supplier/onboarding/terms" },
    { label: "أول منتج", done: s.products > 0, href: "/supplier/products/new" },
    { label: "أول نشر", done: s.published > 0, href: "/supplier/products" },
  ];
}
