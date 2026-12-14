import { expect, test } from "vitest";
import { checkFiles, inquiryPath, INQUIRY_FILE_MAX } from "@/lib/partners/inquiry-files";

const f = (type: string, size = 1000, name = "a") => new File([new Uint8Array(size)], name, { type });
const ID = "11111111-1111-4111-8111-111111111111";

test("attachments: up to five images or PDFs of at most 10 MB", () => {
  expect(checkFiles([f("image/jpeg"), f("image/png"), f("image/webp"), f("application/pdf"), f("application/pdf")])).toBeNull();
  expect(checkFiles(Array.from({ length: 6 }, () => f("image/png")))).toBe("يمكن إرفاق 5 ملفات كحد أقصى");
  expect(checkFiles([f("text/plain")])).toBe("الملف يجب أن يكون صورة أو PDF حتى 10 ميجابايت");
  expect(checkFiles([f("application/x-msdownload")])).toBe("الملف يجب أن يكون صورة أو PDF حتى 10 ميجابايت");
  expect(checkFiles([f("application/pdf", INQUIRY_FILE_MAX + 1)])).toBe("الملف يجب أن يكون صورة أو PDF حتى 10 ميجابايت");
});

test("an attachment path stays inside its conversation and uses a safe extension", () => {
  expect(inquiryPath(ID, "application/pdf")).toMatch(new RegExp(`^${ID}/[0-9a-f-]{36}\\.pdf$`));
  expect(inquiryPath(ID, "image/jpeg")).toMatch(/\.jpg$/);
  expect(() => inquiryPath("../x", "image/png")).toThrow();
});
