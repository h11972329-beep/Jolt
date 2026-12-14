// Attachment rules for inquiry messages, shared by the browser form and the server actions (the database checks the same paths).
export const INQUIRY_BUCKET = "inquiry-files";

export const INQUIRY_FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export const INQUIRY_FILE_MAX = 10 * 1024 * 1024;
export const INQUIRY_MAX_FILES = 5;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The files a form actually sent (an empty file input sends one empty file). */
export const sentFiles = (files: FormDataEntryValue[]): File[] => files.filter((f): f is File => f instanceof File && f.size > 0);

/** The Arabic error for the first broken rule, or null. */
export function checkFiles(files: { type: string; size: number }[]): string | null {
  if (files.length > INQUIRY_MAX_FILES) return "يمكن إرفاق 5 ملفات كحد أقصى";
  if (files.some((f) => !(f.type in EXT) || f.size > INQUIRY_FILE_MAX)) return "الملف يجب أن يكون صورة أو PDF حتى 10 ميجابايت";
  return null;
}

/** `<inquiry id>/<uuid>.<ext>`: the only shape the database accepts. */
export function inquiryPath(inquiryId: string, type: string): string {
  if (!UUID.test(inquiryId) || !(type in EXT)) throw new Error("FILE_INVALID");
  return `${inquiryId.toLowerCase()}/${crypto.randomUUID()}.${EXT[type]}`;
}
