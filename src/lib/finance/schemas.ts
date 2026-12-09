import { z } from "zod";
import { digits, ibanValid, run, type Parsed } from "@/lib/onboarding/schemas";

export type BankAccountData = { bankName: string; iban: string; beneficiaryName: string; nationalIdLast4: string | null };
type BankField = "bank_name" | "iban" | "beneficiary_name" | "national_id_last4";

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** The payout bank account: a valid Saudi IBAN (SA + 22 digits, spaces and Arabic digits allowed), the bank's and the
 *  beneficiary's names, and optionally the last 4 digits of the beneficiary's ID. */
export function parseBankAccount(fd: FormData): Parsed<BankField, BankAccountData> {
  const schema = z.object({
    bank_name: z.preprocess(text, z.string().min(2, "أدخل اسم البنك").max(80, "اسم البنك طويل جداً")),
    iban: z.preprocess((v) => digits(v).replace(/[\s-]/g, "").toUpperCase(), z.string().refine(ibanValid, "رقم الآيبان غير صحيح")),
    beneficiary_name: z.preprocess(text, z.string().min(2, "أدخل اسم المستفيد كما في البنك").max(120, "الاسم طويل جداً")),
    national_id_last4: z.preprocess(digits, z.string().regex(/^(\d{4})?$/, "أدخل آخر 4 أرقام من الهوية أو اتركه فارغاً")),
  }).transform((d) => ({ bankName: d.bank_name, iban: d.iban, beneficiaryName: d.beneficiary_name, nationalIdLast4: d.national_id_last4 || null }));
  return run(schema, Object.fromEntries(fd));
}

export const BANK_DOC_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
export const BANK_DOC_MAX = 5 * 1024 * 1024;

export type BankStatus = "unverified" | "pending" | "verified" | "rejected";
export type BankState = { ok: boolean; status?: BankStatus; errors?: Partial<Record<BankField | "form", string>>; values?: Record<string, string> };
export type DocState = { ok: boolean; error?: string };
export type BankAccountView = { bankName: string; iban: string; beneficiaryName: string; nationalIdLast4: string | null; status: string; hasDoc: boolean };
