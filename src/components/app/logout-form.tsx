"use client";
import { clearOfflinePages } from "@/lib/pwa/clear-offline";

/** Clears this browser's unsaved onboarding drafts and the offline page copies (they may hold another person's data) before signing out. */
export function LogoutForm({ action, children }: { action: () => Promise<void>; children: React.ReactNode }) {
  return (
    <form action={action} onSubmit={() => {
      try {
        Object.keys(localStorage).filter((k) => k.startsWith("jolt:onb:")).forEach((k) => localStorage.removeItem(k));
      } catch {}
      clearOfflinePages();
    }}>
      {children}
    </form>
  );
}
