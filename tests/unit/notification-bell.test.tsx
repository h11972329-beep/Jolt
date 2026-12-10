import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

type Row = { id: string; type: string; payload: Record<string, unknown>; read_at: string | null; created_at: string };
let rows: Row[] = [];
let onInsert: ((p: { new: Row & { channel: string; user_id: string } }) => void) | null = null;
const query = { eq: [] as unknown[][] };
const removeChannel = vi.fn();
const fake = {
  auth: { getUser: vi.fn(async () => ({ data: { user: { id: "u1" } } })) },
  from: vi.fn(() => {
    const chain = {
      select: () => chain,
      eq: (...a: unknown[]) => (query.eq.push(a), chain),
      order: () => chain,
      limit: async () => ({ data: rows, error: null }),
    };
    return chain;
  }),
  channel: vi.fn(() => {
    const ch = {
      on: (_e: string, filter: unknown, cb: typeof onInsert) => ((ch as { filter?: unknown }).filter = filter, (onInsert = cb), ch),
      subscribe: () => ch,
    };
    return ch;
  }),
  removeChannel,
};
vi.mock("@/lib/supabase/client", () => ({ createBrowserSupabase: () => fake }));
const markAllRead = vi.fn(async () => ({ ok: true }));
const saveSubscription = vi.fn<(k: unknown) => Promise<{ ok: boolean }>>(async () => ({ ok: true }));
vi.mock("@/app/notifications/actions", () => ({ markAllRead: () => markAllRead(), saveSubscription: (k: unknown) => saveSubscription(k), removeSubscription: vi.fn() }));
const push = { available: false, current: null as null | { endpoint: string; p256dh: string; auth: string } };
vi.mock("@/lib/notifications/push-client", () => ({
  pushAvailable: async () => push.available,
  currentPushKeys: async () => push.current,
  subscribePush: async () => null,
}));
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("next/link", () => ({ default: ({ children, href, onClick }: { children: React.ReactNode; href: string; onClick?: () => void }) => <a href={href} onClick={onClick}>{children}</a> }));
const play = vi.fn(async () => {});
vi.stubGlobal("Audio", vi.fn(function () { return { play }; }));

const { NotificationBell } = await import("@/components/app/notification-bell");

beforeEach(() => {
  rows = [
    { id: "a", type: "booking_request", payload: { reference: "JLT-7" }, read_at: null, created_at: "2026-12-10T09:00:00Z" },
    { id: "b", type: "payout_sent", payload: { amount: 150 }, read_at: "2026-12-10T10:00:00Z", created_at: "2026-12-09T09:00:00Z" },
  ];
  onInsert = null; query.eq = []; push.available = false; push.current = null; saveSubscription.mockClear(); markAllRead.mockClear(); refresh.mockClear(); play.mockClear();
});

test("the bell shows how many are unread and lists my in-app notifications in Arabic", async () => {
  render(<NotificationBell area="owner" />);
  const bell = await screen.findByRole("button", { name: "الإشعارات (1 غير مقروء)" });
  expect(query.eq).toEqual(expect.arrayContaining([["user_id", "u1"], ["channel", "in_app"]]));
  fireEvent.click(bell);
  expect(screen.getByText("طلب حجز جديد")).toBeInTheDocument();
  expect(screen.getByText(/JLT-7/)).toBeInTheDocument();
  expect(screen.getByText("تم تحويل مستحقاتك")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /طلب حجز جديد/ })).toHaveAttribute("href", "/owner/bookings");
});

test("«تحديد الكل كمقروء» clears the badge", async () => {
  render(<NotificationBell area="owner" />);
  fireEvent.click(await screen.findByRole("button", { name: "الإشعارات (1 غير مقروء)" }));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "تحديد الكل كمقروء" })); });
  expect(markAllRead).toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "الإشعارات" })).toBeInTheDocument();
});

test("a new notification arrives live at the top; nothing at all says so plainly", async () => {
  rows = [];
  render(<NotificationBell area="owner" />);
  const bell = await screen.findByRole("button", { name: "الإشعارات" });
  fireEvent.click(bell);
  expect(screen.getByText("لا توجد إشعارات بعد")).toBeInTheDocument();
  await waitFor(() => expect(onInsert).not.toBeNull());
  act(() => onInsert!({ new: { id: "c", type: "booking_paid", payload: { reference: "JLT-9" }, read_at: null, created_at: new Date().toISOString(), channel: "in_app", user_id: "u1" } }));
  expect(screen.getByText("حجز مدفوع")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "الإشعارات (1 غير مقروء)" })).toBeInTheDocument();
  expect(play).not.toHaveBeenCalled();
});

test("a provider hears the alert for a new order and the page refreshes to show it", async () => {
  rows = [];
  render(<NotificationBell area="provider" />);
  await waitFor(() => expect(onInsert).not.toBeNull());
  await act(async () => onInsert!({ new: { id: "d", type: "service_order_new", payload: { reference: "SRV-1" }, read_at: null, created_at: new Date().toISOString(), channel: "in_app", user_id: "u1" } }));
  expect(play).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalled();
});

test("rows for other channels or people that slip through are ignored", async () => {
  rows = [];
  render(<NotificationBell area="admin" />);
  await screen.findByRole("button", { name: "الإشعارات" });
  await waitFor(() => expect(onInsert).not.toBeNull());
  act(() => onInsert!({ new: { id: "e", type: "booking_paid", payload: {}, read_at: null, created_at: new Date().toISOString(), channel: "in_app", user_id: "someone-else" } }));
  act(() => onInsert!({ new: { id: "f", type: "booking_paid", payload: {}, read_at: null, created_at: new Date().toISOString(), channel: "sms", user_id: "u1" } }));
  expect(screen.getByRole("button", { name: "الإشعارات" })).toBeInTheDocument();
});

test("a browser already subscribed is claimed for whoever is signed in now", async () => {
  push.available = true;
  push.current = { endpoint: "https://push.example/1", p256dh: "k", auth: "a" };
  render(<NotificationBell area="owner" />);
  await waitFor(() => expect(saveSubscription).toHaveBeenCalledWith(push.current));
  fireEvent.click(await screen.findByRole("button", { name: "الإشعارات (1 غير مقروء)" }));
  expect(screen.queryByRole("button", { name: "تفعيل التنبيهات على هذا الجهاز" })).toBeNull();
});

test("a browser that can take push but has none offers to turn it on", async () => {
  push.available = true;
  render(<NotificationBell area="owner" />);
  fireEvent.click(await screen.findByRole("button", { name: "الإشعارات (1 غير مقروء)" }));
  expect(await screen.findByRole("button", { name: "تفعيل التنبيهات على هذا الجهاز" })).toBeInTheDocument();
  expect(saveSubscription).not.toHaveBeenCalled();
});
