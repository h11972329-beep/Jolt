import Link from "next/link";
import { ChevronLeft, Crown } from "lucide-react";
import { cn } from "@/lib/cn";
import { bannerFor, type MySubscription } from "@/lib/owner/subscription";

/** The dashboard's subscription nudge (trial countdown, expiry, last days of a paid month). */
export function SubscriptionBanner({ sub }: { sub: MySubscription }) {
  const b = bannerFor(sub);
  if (!b) return null;
  return (
    <Link href="/owner/subscription"
      className={cn("flex items-center gap-3 rounded-card border px-4 py-3 font-semibold text-ink",
        b.tone === "warn" ? "border-amber-200 bg-amber-50 hover:border-amber-300" : "border-gold/40 bg-jolt-50 hover:border-gold")}>
      <Crown className="size-5 shrink-0 text-gold" aria-hidden />
      <span>{b.text}</span>
      <ChevronLeft className="ms-auto size-4 text-muted" aria-hidden />
    </Link>
  );
}
