// Receipt rules shared by the browser and the server actions (the database checks the same paths).
export const RECEIPT_BUCKET = "order-receipts";
export const RECEIPT_MAX = 5 * 1024 * 1024;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const RECEIPT_ACCEPT = Object.keys(EXT).join(",");

/** The Arabic error for a receipt that breaks the rules, or null. */
export function checkReceipt(f: { type: string; size: number }): string | null {
  return !(f.type in EXT) || f.size <= 0 || f.size > RECEIPT_MAX ? "أرفق إيصال الدفع صورة أو PDF حتى 5 ميجابايت" : null;
}

/** `<order id>/<uuid>.<ext>`: the only shape the database accepts. */
export function receiptPath(orderId: string, type: string): string {
  if (!UUID.test(orderId) || !(type in EXT)) throw new Error("FILE_INVALID");
  return `${orderId.toLowerCase()}/${crypto.randomUUID()}.${EXT[type]}`;
}
