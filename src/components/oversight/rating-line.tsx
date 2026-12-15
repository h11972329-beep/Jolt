import { Star } from "lucide-react";
import { ratingText, type Rating } from "@/lib/oversight/oversight";

/** The supplier's average from verified orders; nothing below three reviews. */
export function RatingLine({ rating }: { rating: Rating }) {
  const t = ratingText(rating);
  if (!t) return null;
  return <p className="flex items-center gap-1 text-sm text-ink"><Star className="size-4 fill-amber-400 text-amber-400" aria-hidden /><span>{t}</span></p>;
}
