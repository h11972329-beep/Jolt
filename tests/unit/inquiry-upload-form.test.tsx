import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

const prepare = vi.fn();
const upload = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/lib/partners/actions", () => ({ prepareInquiryUploads: (...a: unknown[]) => prepare(...a) }));
vi.mock("@/lib/supabase/client", () => ({
  createBrowserSupabase: () => ({ storage: { from: (bucket: string) => ({ uploadToSignedUrl: (...a: unknown[]) => upload(bucket, ...a) }) } }),
}));
const { MessageForm } = await import("@/components/partners/message-form");

const pdf = (size = 8 * 1024 * 1024) => new File([new Uint8Array(size)], "quote.pdf", { type: "application/pdf" });
const pick = (files: File[]) => fireEvent.change(screen.getByLabelText(/إرفاق صور أو PDF/), { target: { files } });
const ID = "11111111-1111-4111-8111-111111111111";
beforeEach(() => { prepare.mockReset(); upload.mockReset(); });

test("files go straight to storage through signed links; the action gets only the text and the paths", async () => {
  prepare.mockResolvedValue({ ok: true, inquiryId: ID, uploads: [{ path: `${ID}/a.pdf`, token: "t1" }] });
  upload.mockResolvedValue({ error: null });
  const action = vi.fn(async () => ({ ok: true }));
  render(<MessageForm action={action} hidden={{ product: "p1", city: 3 }} />);
  fireEvent.change(screen.getByLabelText("رسالتك"), { target: { value: "عرض سعر مرفق" } });
  const file = pdf();
  pick([file]);
  fireEvent.click(screen.getByRole("button", { name: "إرسال" }));
  await waitFor(() => expect(action).toHaveBeenCalled());
  expect(prepare).toHaveBeenCalledWith({ product: "p1", city: "3", inquiry: "" }, [{ type: "application/pdf", size: file.size }]);
  expect(upload).toHaveBeenCalledWith("inquiry-files", `${ID}/a.pdf`, "t1", file, { contentType: "application/pdf" });
  const fd = (action.mock.calls[0] as unknown as [unknown, FormData])[1];
  expect(fd.get("inquiry")).toBe(ID);
  expect(JSON.parse(String(fd.get("paths")))).toEqual([`${ID}/a.pdf`]);
  expect(fd.get("body")).toBe("عرض سعر مرفق");
  expect(fd.getAll("files")).toEqual([]);
});

test("a refused check stops before any upload and shows the reason", async () => {
  prepare.mockResolvedValue({ ok: false, message: "لم يعد هذا المنتج متاحاً، لا يمكن إرسال رسائل جديدة" });
  const action = vi.fn(async () => ({ ok: true }));
  render(<MessageForm action={action} hidden={{ inquiry: ID }} />);
  pick([pdf(1000)]);
  fireEvent.click(screen.getByRole("button", { name: "إرسال" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("لم يعد هذا المنتج متاحاً");
  expect(upload).not.toHaveBeenCalled();
  expect(action).not.toHaveBeenCalled();
});

test("too many files are refused in the browser; a failed upload is reported", async () => {
  const action = vi.fn(async () => ({ ok: true }));
  render(<MessageForm action={action} hidden={{ inquiry: ID }} />);
  pick(Array.from({ length: 6 }, () => pdf(10)));
  fireEvent.click(screen.getByRole("button", { name: "إرسال" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("يمكن إرفاق 5 ملفات كحد أقصى");
  expect(prepare).not.toHaveBeenCalled();
  prepare.mockResolvedValue({ ok: true, inquiryId: ID, uploads: [{ path: `${ID}/a.pdf`, token: "t1" }] });
  upload.mockResolvedValue({ error: { message: "boom" } });
  pick([pdf(10)]);
  fireEvent.click(screen.getByRole("button", { name: "إرسال" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("تعذّر رفع المرفقات");
  expect(action).not.toHaveBeenCalled();
});
