"use client";

/** Clears this browser's unsaved onboarding drafts (they may hold another owner's typing) before signing out. */
export function LogoutForm({ action, children }: { action: () => Promise<void>; children: React.ReactNode }) {
  return (
    <form action={action} onSubmit={() => {
      try {
        Object.keys(localStorage).filter((k) => k.startsWith("jolt:onb:")).forEach((k) => localStorage.removeItem(k));
      } catch {}
    }}>
      {children}
    </form>
  );
}
