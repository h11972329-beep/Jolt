import { ibanValid, normalizeIban } from "@/lib/iban";

export type RefundIbanState = { ok: boolean; message?: string; errors?: Partial<Record<"iban" | "name", string>> };

/** The guest's refund account from the form: the IBAN normalised (spaces, dashes, Arabic digits) and checked. */
export function parseRefundIban(fd: FormData):
  { ok: true; iban: string; name: string } | { ok: false; errors: NonNullable<RefundIbanState["errors"]> } {
  const iban = normalizeIban(String(fd.get("iban") ?? ""));
  const name = String(fd.get("name") ?? "").trim();
  if (!ibanValid(iban)) return { ok: false, errors: { iban: "رقم الآيبان غير صحيح" } };
  if (name.length < 2 || name.length > 120) return { ok: false, errors: { name: "أدخل الاسم كما في البنك" } };
  return { ok: true, iban, name };
}
