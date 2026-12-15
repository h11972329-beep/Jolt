"use client";
import { useEffect, useState } from "react";
import { BellRing, Share, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { saveSubscription } from "@/app/notifications/actions";
import { currentPushKeys, pushAvailable, subscribePush } from "@/lib/notifications/push-client";

const DISMISSED = "jolt.push-prompt.dismissed";
type View = "hidden" | "enable" | "iphone" | "refused" | "on";

function isIphoneBrowser(): boolean {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  return ios && !standalone;
}

/** Invites the person to turn on phone notifications, so messages from Jolt reach them with a banner and their phone's sound. */
export function PushPrompt() {
  const [view, setView] = useState<View>("hidden");
  useEffect(() => {
    let live = true;
    (async () => {
      if (localStorage.getItem(DISMISSED)) return;
      if (await pushAvailable()) {
        if (!(await currentPushKeys()) && Notification.permission === "default" && live) setView("enable");
      } else if (isIphoneBrowser() && live) {
        setView("iphone");
      }
    })().catch(() => {});
    return () => { live = false; };
  }, []);

  if (view === "hidden") return null;
  const dismiss = () => { localStorage.setItem(DISMISSED, "1"); setView("hidden"); };
  async function enable() {
    const keys = await subscribePush().catch(() => null);
    setView(keys && (await saveSubscription(keys)).ok ? "on" : "refused");
  }

  return (
    <section aria-label="تنبيهات الجوال" className="relative rounded-card border border-line/70 bg-white p-4 pe-10 shadow-soft">
      <button type="button" onClick={dismiss} aria-label="إخفاء" className="absolute end-2 top-2 grid size-8 place-items-center rounded-full text-muted hover:bg-ink/5">
        <X className="size-4" aria-hidden />
      </button>
      <p className="flex items-center gap-2 font-semibold text-ink"><BellRing className="size-5 text-jolt" aria-hidden />فعّل تنبيهات Jolt على جوالك</p>
      {view === "enable" && (
        <div className="mt-2 space-y-3">
          <p className="text-sm text-muted">تصلك رسائل Jolt وطلباتك الجديدة كإشعار على شاشة جوالك مع صوت التنبيه.</p>
          <Button size="sm" onClick={enable}>تفعيل التنبيهات</Button>
        </div>
      )}
      {view === "iphone" && (
        <ol className="mt-2 list-decimal space-y-1 ps-5 text-sm text-ink">
          <li>افتح Jolt في متصفح Safari.</li>
          <li>اضغط زر المشاركة <Share className="inline size-4 align-text-bottom" aria-label="مشاركة" /> ثم «إضافة إلى الشاشة الرئيسية».</li>
          <li>افتح Jolt من أيقونته على الشاشة الرئيسية، ثم اضغط «تفعيل التنبيهات».</li>
        </ol>
      )}
      {view === "on" && <p role="status" className="mt-2 text-sm text-success">تم تفعيل التنبيهات على هذا الجهاز.</p>}
      {view === "refused" && <p role="status" className="mt-2 text-sm text-muted">لم يُسمح بالتنبيهات. يمكنك تفعيلها لاحقاً من إعدادات المتصفح.</p>}
    </section>
  );
}
