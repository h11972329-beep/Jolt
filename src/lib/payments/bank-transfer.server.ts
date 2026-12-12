import "server-only";
import { createAdminSupabase } from "@/lib/supabase/admin";

// The server's side of bank transfers (0027–0028). The database decides every state; this module only stores the
// guest's receipt in the private transfer-receipts bucket and reports its path. Receipts are read through short
// signed URLs issued after the caller checked who may see them.

export const RECEIPT_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
export const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;
const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const BUCKET = "transfer-receipts";
const TOKEN = /^[0-9a-f]{48}$/;

export type ReceiptResult = "received" | "replaced" | "late";
export type OpenedTransfer = { payment_id: string; amount: number; reference: string; expires_at: string };

/** The database calls this module needs (service_role). */
export interface TransferDb {
  openBankTransfer(token: string): Promise<OpenedTransfer>;
  /** The booking's bank-transfer payment that can still take a receipt, or null. */
  receiptPaymentId(token: string): Promise<string | null>;
  submitReceipt(token: string, path: string): Promise<ReceiptResult>;
}

export interface ReceiptStorage {
  upload(path: string, file: File): Promise<void>;
  remove(path: string): Promise<void>;
  signedUrl(path: string, seconds: number): Promise<string | null>;
}

const ERRORS: Record<string, string> = {
  NOT_ACCEPTING_RECEIPTS: "انتهت مهلة رفع الإيصال لهذا الحجز.",
  NOT_PAYABLE: "انتهت مهلة الدفع لهذا الحجز. حدّث الصفحة لمعرفة حالته.",
  FILE_TYPE: "الملف يجب أن يكون صورة أو PDF.",
  FILE_SIZE: "الحد الأقصى 5 ميجابايت.",
};
const FAILED = "تعذّر رفع الإيصال، حاول مرة أخرى.";
const message = (e: unknown, fallback = FAILED) => {
  const raw = e instanceof Error ? e.message : String(e ?? "");
  const code = Object.keys(ERRORS).find((k) => raw.includes(k));
  return code ? ERRORS[code] : fallback;
};

function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

export function supabaseTransferDb(sb: ReturnType<typeof createAdminSupabase>): TransferDb {
  return {
    async openBankTransfer(token) {
      const { data, error } = await sb.rpc("open_bank_transfer", { p_token: token });
      fail(error);
      const row = (data as OpenedTransfer[] | null)?.[0];
      if (!row) throw new Error("NOT_PAYABLE");
      return { ...row, amount: Number(row.amount) };
    },
    async receiptPaymentId(token) {
      const { data, error } = await sb.from("payments").select("id, bookings!inner(tracking_token)")
        .eq("gateway", "bank_transfer").in("status", ["initiated", "receipt_review"])
        .eq("bookings.tracking_token", token).order("created_at", { ascending: false }).limit(1);
      fail(error);
      return (data as { id: string }[] | null)?.[0]?.id ?? null;
    },
    async submitReceipt(token, path) {
      const { data, error } = await sb.rpc("submit_transfer_receipt", { p_token: token, p_path: path });
      fail(error);
      return (data as { result: ReceiptResult }).result;
    },
  };
}

export function supabaseReceiptStorage(sb: ReturnType<typeof createAdminSupabase>): ReceiptStorage {
  return {
    async upload(path, file) {
      const { error } = await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
      fail(error);
    },
    async remove(path) {
      await sb.storage.from(BUCKET).remove([path]);
    },
    async signedUrl(path, seconds) {
      const { data } = await sb.storage.from(BUCKET).createSignedUrl(path, seconds);
      return data?.signedUrl ?? null;
    },
  };
}

type Deps = { db: TransferDb; storage: ReceiptStorage };
const defaults = (): Deps => {
  const sb = createAdminSupabase();
  return { db: supabaseTransferDb(sb), storage: supabaseReceiptStorage(sb) };
};

/** Opens (or reuses) the booking's transfer and its 10-minute hold. */
export async function openBankTransfer(token: string, db?: TransferDb):
  Promise<{ paymentId: string; amount: number; reference: string; expiresAt: string } | { error: string }> {
  if (!TOKEN.test(token)) return { error: ERRORS.NOT_PAYABLE };
  try {
    const r = await (db ?? defaults().db).openBankTransfer(token);
    return { paymentId: r.payment_id, amount: r.amount, reference: r.reference, expiresAt: r.expires_at };
  } catch (e) {
    return { error: message(e, ERRORS.NOT_PAYABLE) };
  }
}

/** Checks and stores the guest's receipt, then reports it; an upload the database refuses is removed again. */
export async function submitReceipt(token: string, file: File, deps?: Deps):
  Promise<{ ok: true; result: ReceiptResult } | { ok: false; error: string }> {
  if (!TOKEN.test(token)) return { ok: false, error: ERRORS.NOT_ACCEPTING_RECEIPTS };
  if (!(RECEIPT_TYPES as readonly string[]).includes(file.type)) return { ok: false, error: ERRORS.FILE_TYPE };
  if (file.size <= 0 || file.size > RECEIPT_MAX_BYTES) return { ok: false, error: ERRORS.FILE_SIZE };
  let d: Deps;
  try {
    d = deps ?? defaults();
  } catch {
    return { ok: false, error: FAILED };
  }
  let paymentId: string | null;
  try {
    paymentId = await d.db.receiptPaymentId(token);
  } catch {
    return { ok: false, error: FAILED };
  }
  if (!paymentId) {
    // No transfer opened yet (opening it failed when the booking was made): open it now, while the hold runs.
    try {
      paymentId = (await d.db.openBankTransfer(token)).payment_id;
    } catch {
      return { ok: false, error: ERRORS.NOT_ACCEPTING_RECEIPTS };
    }
  }
  const path = `${paymentId}/${Date.now()}.${EXT[file.type]}`;
  try {
    await d.storage.upload(path, file);
  } catch {
    return { ok: false, error: FAILED };
  }
  try {
    return { ok: true, result: await d.db.submitReceipt(token, path) };
  } catch (e) {
    await d.storage.remove(path).catch(() => undefined);
    return { ok: false, error: message(e) };
  }
}

/** A 10-minute link to a stored receipt. Callers check the reader is the property's owner or an admin first. */
export async function receiptSignedUrl(path: string, storage?: ReceiptStorage): Promise<string | null> {
  try {
    return await (storage ?? defaults().storage).signedUrl(path, 600);
  } catch {
    return null;
  }
}

/** The current receipt of a booking's bank transfer (service role). Callers check the booking is the reader's first. */
export async function receiptPathForBooking(bookingId: string): Promise<string | null> {
  try {
    const sb = createAdminSupabase();
    const { data } = await sb.from("transfer_receipts").select("file_path, payments!inner(booking_id, gateway)")
      .eq("payments.booking_id", bookingId).eq("payments.gateway", "bank_transfer").eq("superseded", false)
      .order("created_at", { ascending: false }).limit(1);
    return (data as { file_path: string }[] | null)?.[0]?.file_path ?? null;
  } catch {
    return null;
  }
}

/** Applies expiry and the owners' 25-minute windows now (a page load), so nothing waits for the next cron tick. */
export async function applyTransferWindows(): Promise<void> {
  try {
    await createAdminSupabase().rpc("process_transfer_windows");
  } catch {
    // best effort: the per-minute job applies them anyway
  }
}

/** Stores a file in the private receipts bucket at `path` (service role). Callers validate type, size and path. */
export async function uploadReceiptFile(path: string, file: File): Promise<void> {
  await supabaseReceiptStorage(createAdminSupabase()).upload(path, file);
}

export async function removeReceiptFile(path: string): Promise<void> {
  await supabaseReceiptStorage(createAdminSupabase()).remove(path);
}
