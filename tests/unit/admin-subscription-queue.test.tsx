import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { SubscriptionReceiptsQueue } from "@/components/admin/finance/subscription-receipts-queue";
import { formatSAR } from "@/lib/money";

const act = async () => ({ ok: true });
const row = { paymentId: "p1", reference: "SUB-XYZ", ownerName: "أبو فهد", ownerEmail: "o@x.test", planName: "بريميوم",
  amount: 20000, receiptUrl: "https://files/r.pdf", uploadedAt: "2026-12-12T06:00:00Z" };

test("each subscription receipt shows who, what and the two decisions", () => {
  render(<SubscriptionReceiptsQueue rows={[row]} confirm={act} reject={act} />);
  expect(screen.getByText("SUB-XYZ")).toBeTruthy();
  expect(screen.getByText(/أبو فهد/)).toBeTruthy();
  expect(screen.getByText(/بريميوم/)).toBeTruthy();
  expect(screen.getByText(formatSAR(20000))).toBeTruthy();
  expect(screen.getByRole("link", { name: "عرض الإيصال" }).getAttribute("href")).toBe("https://files/r.pdf");
  expect(screen.getByRole("button", { name: "تأكيد وتفعيل الاشتراك" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "رفض" })).toBeTruthy();
});

test("an empty queue says so", () => {
  render(<SubscriptionReceiptsQueue rows={[]} confirm={act} reject={act} />);
  expect(screen.getByText("لا اشتراكات بانتظار المراجعة")).toBeTruthy();
});
