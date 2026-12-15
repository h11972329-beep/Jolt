"use client";
import { useState } from "react";
import { Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useOrderAction, type OrderAction } from "@/components/purchases/order-action";
import type { Review } from "@/lib/oversight/oversight";

export function Stars({ n }: { n: number }) {
  return (
    <span role="img" aria-label={`${n} من 5 نجوم`} className="inline-flex">
      {[1, 2, 3, 4, 5].map((i) => <Star key={i} className={`size-4 ${i <= n ? "fill-amber-400 text-amber-400" : "text-line"}`} aria-hidden />)}
    </span>
  );
}

/** The owner rates a completed order once; the supplier replies once; both see the review. */
export function ReviewPanel({ order, status, role, review, actions }: {
  order: string; status: string; role: "owner" | "supplier" | "admin"; review: Review | null;
  actions: { review: OrderAction; reply: OrderAction };
}) {
  if (!review) return role === "owner" && status === "completed" ? <ReviewForm order={order} action={actions.review} /> : null;
  return (
    <section aria-labelledby="order-review" className="space-y-2 rounded-card border border-line bg-white p-4">
      <h2 id="order-review" className="text-lg font-bold text-ink">تقييم الطلب</h2>
      <Stars n={review.stars} />
      {review.hidden && <p className="text-xs text-muted">أخفت إدارة Jolt هذا التقييم من صفحة المورد.</p>}
      {review.comment && <p className="whitespace-pre-line text-sm leading-7">{review.comment}</p>}
      {review.reply ? (
        <div className="rounded-control bg-ink/[0.04] px-3 py-2 text-sm"><p className="text-xs font-semibold text-muted">ردّ المورد</p><p className="leading-7">{review.reply}</p></div>
      ) : role === "supplier" && <ReplyForm review={review.id} order={order} action={actions.reply} />}
    </section>
  );
}

function ReviewForm({ order, action }: { order: string; action: OrderAction }) {
  const [stars, setStars] = useState(0);
  const { state, run, pending } = useOrderAction(action);
  return (
    <form action={run} aria-labelledby="rate-order" className="space-y-3 rounded-card border border-line bg-white p-4">
      <h2 id="rate-order" className="text-lg font-bold text-ink">قيّم تجربتك مع المورد</h2>
      <input type="hidden" name="order" value={order} />
      <fieldset className="flex gap-1">
        <legend className="sr-only">عدد النجوم</legend>
        {[1, 2, 3, 4, 5].map((i) => (
          <label key={i} className="cursor-pointer">
            <input type="radio" name="stars" value={i} className="sr-only" checked={stars === i} onChange={() => setStars(i)} aria-label={`${i} من 5`} />
            <Star className={`size-7 ${i <= stars ? "fill-amber-400 text-amber-400" : "text-line"}`} aria-hidden />
          </label>
        ))}
      </fieldset>
      <div>
        <Label htmlFor={`review-${order}`}>تعليقك (اختياري)</Label>
        <Textarea id={`review-${order}`} name="comment" rows={3} maxLength={500} />
      </div>
      {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
      <Button type="submit" loading={pending} disabled={stars === 0}>إرسال التقييم</Button>
    </form>
  );
}

function ReplyForm({ review, order, action }: { review: string; order: string; action: OrderAction }) {
  const [body, setBody] = useState("");
  const { state, run, pending } = useOrderAction(action);
  return (
    <form action={run} className="space-y-2">
      <input type="hidden" name="review" value={review} />
      <input type="hidden" name="order" value={order} />
      <Label htmlFor={`reply-${review}`}>ردّك على التقييم (مرة واحدة)</Label>
      <Textarea id={`reply-${review}`} name="body" rows={2} maxLength={500} value={body} onChange={(e) => setBody(e.target.value)} />
      {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
      <Button type="submit" variant="outline" loading={pending} disabled={!body.trim()}>نشر الرد</Button>
    </form>
  );
}
