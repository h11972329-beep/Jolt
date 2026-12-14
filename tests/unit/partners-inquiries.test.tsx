import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { InquiryThreadView } from "@/components/partners/thread";
import { InquiryList } from "@/components/partners/inquiry-list";
import { MessageForm } from "@/components/partners/message-form";
import type { InquiryRow, InquiryThread } from "@/lib/partners/inquiries";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/lib/partners/actions", () => ({ prepareInquiryUploads: vi.fn() }));
vi.mock("@/lib/supabase/client", () => ({ createBrowserSupabase: vi.fn() }));

const thread: InquiryThread = {
  id: "i1", role: "owner", status: "open", locked: false, productId: "p1", productName: "جلسة خارجية", coverUrl: null,
  supplierName: "مصنع الراحة", ownerName: "علي", city: "الرياض",
  messages: [
    { id: "m1", mine: true, sender: "owner", body: "هل يتوفر باللون الرمادي؟", files: [], at: "2026-12-14T08:00:00Z" },
    { id: "m2", mine: false, sender: "supplier", body: "نعم متوفر", files: [{ url: "https://signed.test/a.pdf", name: "مرفق 1" }], at: "2026-12-14T09:00:00Z" },
  ],
};
const noop = vi.fn(async () => ({ ok: true }));

test("the thread shows both sides with names and attachment links", () => {
  render(<InquiryThreadView thread={thread} send={noop} close={noop} />);
  expect(screen.getByText("هل يتوفر باللون الرمادي؟")).toBeInTheDocument();
  expect(screen.getByText("أنت")).toBeInTheDocument();
  expect(screen.getAllByText("مصنع الراحة").length).toBeGreaterThan(0);
  expect(screen.getByRole("link", { name: "مرفق 1" })).toHaveAttribute("href", "https://signed.test/a.pdf");
  expect(screen.getByRole("button", { name: "إرسال" })).toBeInTheDocument();
});

test("a locked thread is read-only", () => {
  render(<InquiryThreadView thread={{ ...thread, locked: true }} send={noop} close={noop} />);
  expect(screen.getByText(/لم يعد هذا المنتج متاحاً/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "إرسال" })).toBeNull();
});

test("the supplier sees the owner's name and «بانتظار ردك» on waiting rows", () => {
  const rows: InquiryRow[] = [{ id: "i1", productName: "جلسة خارجية", coverUrl: null, counterpart: "علي", city: "الرياض", status: "open",
    waiting: true, unread: true, lastAt: "2026-12-14T09:00:00Z" }];
  render(<InquiryList rows={rows} side="supplier" />);
  expect(screen.getByRole("link", { name: /جلسة خارجية/ })).toHaveAttribute("href", "/supplier/inbox/i1");
  expect(screen.getByText("بانتظار ردك")).toBeInTheDocument();
  expect(screen.getByText(/علي/)).toBeInTheDocument();
});

test("the message form shows the action's error", async () => {
  const fail = vi.fn(async () => ({ ok: false, message: "اكتب رسالتك أو أرفق ملفاً" }));
  render(<MessageForm action={fail} hidden={{ inquiry: "i1" }} />);
  fireEvent.click(screen.getByRole("button", { name: "إرسال" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("اكتب رسالتك أو أرفق ملفاً");
  expect(fail).toHaveBeenCalled();
});
