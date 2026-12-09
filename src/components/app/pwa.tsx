"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, Share, X } from "lucide-react";
import { Button } from "@/components/ui/button";

const DISMISS_KEY = "jolt-install-dismissed";
const DISMISS_DAYS = 14;
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

function recentlyDismissed(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY) ?? 0);
    return Date.now() - at < DISMISS_DAYS * 86_400_000;
  } catch { return false; }
}
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
const iosSafari = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios|edgios/i.test(navigator.userAgent);
const noop = () => () => {};

/** Registers the service worker and offers to install the dashboard (Android prompt, iOS instructions). */
export function Pwa() {
  const [promptEvent, setPromptEvent] = useState<InstallEvent | null>(null);
  const [closed, setClosed] = useState(false);
  const iosHint = useSyncExternalStore(noop, () => iosSafari() && !standalone() && !recentlyDismissed(), () => false);

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const onPrompt = (e: Event) => {
      e.preventDefault();
      if (!standalone() && !recentlyDismissed()) setPromptEvent(e as InstallEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  const dismiss = () => {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch {}
    setClosed(true);
  };
  if (closed || (!promptEvent && !iosHint)) return null;
  return (
    <div role="dialog" aria-label="تثبيت Jolt" className="fixed inset-x-3 bottom-20 z-40 mx-auto max-w-md rounded-card border border-line/70 bg-white p-4 shadow-lift lg:bottom-6">
      <button type="button" onClick={dismiss} aria-label="إغلاق" className="absolute end-2 top-2 grid size-8 place-items-center rounded-full text-muted hover:bg-ink/5">
        <X className="size-4" aria-hidden />
      </button>
      <p className="pe-8 font-semibold text-ink">ثبّت Jolt على شاشتك الرئيسية</p>
      {promptEvent ? (
        <Button type="button" size="sm" className="mt-3" onClick={async () => {
          await promptEvent.prompt();
          await promptEvent.userChoice.catch(() => null);
          setPromptEvent(null);
          setClosed(true);
        }}><Download aria-hidden /> تثبيت</Button>
      ) : (
        <p className="mt-2 flex items-center gap-1.5 text-sm text-muted">
          <Share className="size-4 shrink-0" aria-hidden /> اضغط زر المشاركة ثم &quot;إضافة إلى الشاشة الرئيسية&quot;
        </p>
      )}
    </div>
  );
}
