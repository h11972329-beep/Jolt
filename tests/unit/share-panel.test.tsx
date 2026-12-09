import { render, screen } from "@testing-library/react";
import { vi } from "vitest";

vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn(() => Promise.resolve("data:image/png;base64,x")) } }));
vi.mock("@/components/owner/qr-card", () => ({ renderQrCard: vi.fn(), canvasToPng: vi.fn(), canvasToPdf: vi.fn(), download: vi.fn() }));

import { SharePanel } from "@/components/owner/share-panel";

const info = { slug: "beach", name: "شاليه", bookingsEnabled: false, marketplace: true };

test("a draft cannot download printable QR codes, because its link may still change", () => {
  render(<SharePanel base="https://jolt.sa" info={{ ...info, status: "draft" }} />);
  expect(screen.queryByRole("button", { name: /تحميل PNG/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /تحميل PDF/ })).toBeNull();
  expect(screen.queryByText(/طباعتها من الآن/)).toBeNull();
  expect(screen.getAllByText(/أرسل الشاليه للمراجعة/).length).toBeGreaterThan(0);
});

test("once submitted, the slug is locked and the codes can be downloaded", () => {
  render(<SharePanel base="https://jolt.sa" info={{ ...info, status: "pending_review" }} />);
  expect(screen.getAllByRole("button", { name: /تحميل PNG/ })).toHaveLength(2);
});
