"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Send } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { HexCheck } from "@/components/ui/hex-check";
import { submitForReview, type SubmitState } from "@/app/owner/onboarding/actions";
import type { PropertyStatus } from "@/lib/status";

const SENT = "أرسلنا شاليهك للمراجعة، سنبلغك فور اعتماده";

export function SubmitPanel({ propertyId, status, ready }: { propertyId: string; status: PropertyStatus; ready: boolean }) {
  const [state, setState] = useState<SubmitState | null>(null);
  const [pending, start] = useTransition();
  const sent = state?.ok || status !== "draft";

  if (sent) {
    return (
      <div role="status" className="flex flex-col items-center gap-3 rounded-card bg-jolt-50 p-6 text-center">
        <HexCheck className="size-10" />
        <p className="font-semibold text-ink">{status === "active" ? "شاليهك نشط ويستقبل الحجوزات" : SENT}</p>
        <Link href="/owner" className={buttonVariants({ variant: "outline" })}>العودة للوحة المالك</Link>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {state && !state.ok && (
        <FieldError>
          {state.message}
          {state.step && <> — <Link href={`/owner/onboarding/${propertyId}/${state.step}`} className="underline">انتقل للخطوة</Link></>}
        </FieldError>
      )}
      {!ready && <p className="text-sm text-muted">أكمل الخطوات المطلوبة أولاً.</p>}
      <Button size="lg" className="w-full" disabled={!ready} loading={pending}
        onClick={() => start(async () => setState(await submitForReview(propertyId)))}>
        <Send aria-hidden /> إرسال للمراجعة
      </Button>
    </div>
  );
}
