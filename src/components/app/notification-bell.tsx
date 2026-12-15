"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, BellRing } from "lucide-react";
import { markAllRead, saveSubscription } from "@/app/notifications/actions";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { notificationText } from "@/lib/notifications/templates";
import { currentPushKeys, pushAvailable, subscribePush } from "@/lib/notifications/push-client";
import type { Area } from "@/lib/auth/roles";

type Item = { id: string; type: string; payload: Record<string, unknown>; read_at: string | null; created_at: string };

const when = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { timeZone: "Asia/Riyadh", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
const LIMIT = 20;

/** The signed-in person's in-app notifications: live, with an unread count and push opt-in. */
export function NotificationBell({ area }: { area: Area }) {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [open, setOpen] = useState(false);
  const [canPush, setCanPush] = useState(false);
  const [pushState, setPushState] = useState<"idle" | "on" | "refused">("idle");
  const box = useRef<HTMLDivElement>(null);
  const routerRef = useRef(router);
  useEffect(() => { routerRef.current = router; }, [router]);

  useEffect(() => {
    const sb = createBrowserSupabase();
    let live = true;
    let channel: ReturnType<typeof sb.channel> | null = null;
    (async () => {
      const { data } = await sb.auth.getUser();
      const uid = data.user?.id;
      if (!uid || !live) return;
      const { data: rows } = await sb.from("notifications").select("id, type, payload, read_at, created_at")
        .eq("user_id", uid).eq("channel", "in_app").order("created_at", { ascending: false }).limit(LIMIT);
      if (live && rows) setItems(rows as Item[]);
      channel = sb.channel(`notifications:${uid}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${uid}` }, (p: { new: Item & { channel: string; user_id: string } }) => {
          const n = p.new;
          if (n.user_id !== uid || n.channel !== "in_app") return;
          setItems((prev) => (prev.some((i) => i.id === n.id) ? prev : [n, ...prev].slice(0, LIMIT)));
          if (area === "provider" && n.type === "service_order_new") {
            new Audio("/sounds/jolt-alert.wav").play().catch(() => {});
            routerRef.current.refresh();
          } else if (n.type === "platform_message") {
            // A message from Jolt while the app is open: Jolt's sound, and the bell shows it.
            new Audio("/sounds/jolt-alert.wav").play().catch(() => {});
          }
        })
        .subscribe();
    })().catch(() => {});
    pushAvailable().then(async (ok) => {
      if (!live || !ok) return;
      setCanPush(true);
      // Already subscribed (perhaps by someone who used this browser before): it is now this person's.
      const keys = await currentPushKeys();
      if (keys && (await saveSubscription(keys)).ok && live) setPushState("on");
    }).catch(() => {});
    return () => {
      live = false;
      if (channel) sb.removeChannel(channel);
    };
  }, [area]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const unread = items.filter((i) => !i.read_at).length;

  async function readAll() {
    const now = new Date().toISOString();
    setItems((prev) => prev.map((i) => (i.read_at ? i : { ...i, read_at: now })));
    await markAllRead();
  }

  async function enablePush() {
    const keys = await subscribePush().catch(() => null);
    if (keys && (await saveSubscription(keys)).ok) setPushState("on");
    else setPushState("refused");
  }

  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="dialog"
        aria-label={unread ? `الإشعارات (${unread} غير مقروء)` : "الإشعارات"}
        className="relative inline-flex size-9 items-center justify-center rounded-control text-ink hover:bg-ink/5">
        {unread ? <BellRing className="size-5" aria-hidden /> : <Bell className="size-5" aria-hidden />}
        {unread > 0 && (
          <span aria-hidden className="absolute -end-0.5 -top-0.5 grid min-w-4.5 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-4.5 text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div role="dialog" aria-label="الإشعارات"
          className="fixed inset-x-3 top-16 z-50 max-h-[70vh] overflow-y-auto rounded-card border border-line/70 bg-white shadow-lift sm:absolute sm:inset-x-auto sm:end-0 sm:top-11 sm:w-96">
          <div className="sticky top-0 flex items-center justify-between gap-2 border-b border-line/70 bg-white px-4 py-3">
            <h2 className="font-bold text-ink">الإشعارات</h2>
            {unread > 0 && (
              <button type="button" onClick={readAll} className="text-sm font-semibold text-jolt">تحديد الكل كمقروء</button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted">لا توجد إشعارات بعد</p>
          ) : (
            <ul className="divide-y divide-line/70">
              {items.map((i) => {
                const t = notificationText(i.type, i.payload ?? {});
                const inner = (
                  <>
                    <span className="flex items-center gap-2">
                      {!i.read_at && <span aria-hidden className="size-2 shrink-0 rounded-full bg-jolt" />}
                      <span className="font-semibold text-ink">{t.title}</span>
                    </span>
                    <span className="mt-0.5 block text-sm text-ink/80">{t.body}</span>
                    <time dateTime={i.created_at} className="mt-1 block text-xs text-muted">{when.format(new Date(i.created_at))}</time>
                  </>
                );
                return (
                  <li key={i.id}>
                    {t.href
                      ? <Link href={t.href} onClick={() => setOpen(false)} className="block px-4 py-3 hover:bg-canvas">{inner}</Link>
                      : <div className="px-4 py-3">{inner}</div>}
                  </li>
                );
              })}
            </ul>
          )}
          {canPush && pushState !== "on" && (
            <div className="border-t border-line/70 px-4 py-3 text-sm">
              {pushState === "refused"
                ? <p className="text-muted">لم يُسمح بالتنبيهات. فعّلها من إعدادات المتصفح.</p>
                : <button type="button" onClick={enablePush} className="font-semibold text-jolt">تفعيل التنبيهات على هذا الجهاز</button>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
