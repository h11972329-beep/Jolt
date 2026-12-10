vi.mock("server-only", () => ({}));
import { submitReceipt, type ReceiptStorage, type TransferDb } from "@/lib/payments/bank-transfer.server";

const token = "a".repeat(48);

function fakes(rpc: () => Promise<"received" | "replaced" | "late"> = async () => "received") {
  const calls = { upload: [] as string[], remove: [] as string[], submit: [] as [string, string][] };
  const db: TransferDb = {
    async openBankTransfer() { return { payment_id: "p-1", amount: 100000, reference: "BK-1", expires_at: new Date().toISOString() }; },
    async receiptPaymentId() { return "p-1"; },
    async submitReceipt(t, path) { calls.submit.push([t, path]); return rpc(); },
  };
  const storage: ReceiptStorage = {
    async upload(path) { calls.upload.push(path); },
    async remove(path) { calls.remove.push(path); },
    async signedUrl() { return null; },
  };
  return { db, storage, calls };
}
const file = (type: string, size = 1000) => new File([new Uint8Array(size)], "r", { type });

test("rejects a text file and a 6 MB file before any upload", async () => {
  const f = fakes();
  expect(await submitReceipt(token, file("text/plain"), f)).toEqual({ ok: false, error: "الملف يجب أن يكون صورة أو PDF." });
  expect(await submitReceipt(token, file("image/png", 6 * 1024 * 1024), f)).toEqual({ ok: false, error: "الحد الأقصى 5 ميجابايت." });
  expect(f.calls.upload).toHaveLength(0);
});

test("uploads, then calls the RPC with the uploaded path", async () => {
  const f = fakes();
  expect(await submitReceipt(token, file("application/pdf"), f)).toEqual({ ok: true, result: "received" });
  expect(f.calls.upload[0]).toMatch(/^p-1\/\d+\.pdf$/);
  expect(f.calls.submit).toEqual([[token, f.calls.upload[0]]]);
});

test("removes the file when the RPC refuses, with the Arabic message", async () => {
  const f = fakes(async () => { throw new Error("NOT_ACCEPTING_RECEIPTS"); });
  expect(await submitReceipt(token, file("image/jpeg"), f)).toEqual({ ok: false, error: "انتهت مهلة رفع الإيصال لهذا الحجز." });
  expect(f.calls.remove).toEqual(f.calls.upload);
});

test("a bad token is refused without upload", async () => {
  const f = fakes();
  expect((await submitReceipt("x", file("image/png"), f)).ok).toBe(false);
  expect(f.calls.upload).toHaveLength(0);
});

test("final review: with no transfer opened yet, the upload opens it first", async () => {
  const f = fakes();
  f.db.receiptPaymentId = async () => null;
  f.db.openBankTransfer = async () => ({ payment_id: "p-9", amount: 1, reference: "BK-9", expires_at: new Date().toISOString() });
  expect(await submitReceipt(token, file("image/png"), f)).toEqual({ ok: true, result: "received" });
  expect(f.calls.upload[0]).toMatch(/^p-9\//);
});

test("final review: with no transfer and the hold over, nothing is uploaded", async () => {
  const f = fakes();
  f.db.receiptPaymentId = async () => null;
  f.db.openBankTransfer = async () => { throw new Error("NOT_PAYABLE"); };
  expect(await submitReceipt(token, file("image/png"), f)).toEqual({ ok: false, error: "انتهت مهلة رفع الإيصال لهذا الحجز." });
  expect(f.calls.upload).toHaveLength(0);
});
