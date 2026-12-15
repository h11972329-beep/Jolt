"use client";
import Link from "next/link";
import { FileSignature } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { useOrderAction, type OrderAction } from "@/components/purchases/order-action";

export type Agreement = { version: number; body: string; publishedAt: string; accepted: boolean } | null;

/** On the supplier home while the current agreement waits for acceptance. */
export function AgreementBanner({ agreement }: { agreement: Agreement }) {
  if (!agreement || agreement.accepted) return null;
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-amber-300 bg-amber-50 px-4 py-3 text-sm">
      <p className="flex items-center gap-2 font-semibold text-ink"><FileSignature className="size-5" aria-hidden />
        صدرت اتفاقية موردي Jolt (النسخة {agreement.version}). وافق عليها لتواصل نشر المنتجات وتأكيد الطلبات.</p>
      <Link href="/supplier/agreement" className={buttonVariants({ size: "sm" })}>راجع الاتفاقية ووافق عليها</Link>
    </div>
  );
}

/** The agreement text with its acceptance button, or the acceptance already recorded. */
export function AgreementAccept({ agreement, action }: { agreement: NonNullable<Agreement>; action: OrderAction }) {
  const { state, run, pending } = useOrderAction(action);
  return (
    <div className="space-y-4">
      <article className="max-h-[60vh] overflow-y-auto whitespace-pre-line rounded-card border border-line bg-white p-4 text-sm leading-7">{agreement.body}</article>
      {agreement.accepted ? (
        <p role="status" className="rounded-control bg-success-50 px-4 py-3 text-sm font-semibold text-success">وافقت على النسخة {agreement.version} من الاتفاقية.</p>
      ) : (
        <form action={run} className="space-y-2">
          <input type="hidden" name="version" value={agreement.version} />
          <p className="text-sm text-muted">بالضغط على الزر يوافق متجرك على هذه النسخة، وتُسجّل موافقتك باسمك ووقتها.</p>
          {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
          <Button type="submit" loading={pending}>أوافق على الاتفاقية</Button>
        </form>
      )}
    </div>
  );
}
