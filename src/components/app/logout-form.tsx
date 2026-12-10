"use client";
import { clearOfflinePages } from "@/lib/pwa/clear-offline";
import { forgetPush } from "@/lib/notifications/push-client";

/** Clears this browser's unsaved onboarding drafts the offline page copies and this browser's push subscription (they belong to the person leaving) before signing out. */
export function LogoutForm({ action, children }: { action: () => Promise<void>; children: React.ReactNode }) {
  return (
    <form action={action} onSubmit={() => {
      try {
        Object.keys(localStorage).filter((k) => k.startsWith("jolt:onb:")).forEach((k) => localStorage.removeItem(k));
      } catch {}
      clearOfflinePages();
      forgetPush();
    }}>
      {children}
    </form>
  );
}
