"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BellRing, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Countdown } from "@/components/orders/countdown";
import { createAlertLoop, type AlertLoop } from "@/lib/sound/alert";

export type WaitingOrder = { id: string; reference: string; service_name: string; property_name: string; respond_by: string | null };

/** New orders waiting for an answer: a repeating three-note alert while any wait, and a countdown on each. */
export function NewOrdersAlert({ orders }: { orders: WaitingOrder[] }) {
  const loop = useRef<AlertLoop | null>(null);
  const [blocked, setBlocked] = useState(false);
  const waiting = orders.length > 0;
  useEffect(() => {
    if (!waiting) return;
    loop.current ??= createAlertLoop();
    const l = loop.current;
    l.start().then(() => setBlocked(false), () => setBlocked(true));
    return () => l.stop();
  }, [waiting]);
  if (!waiting) return null;
  async function enable() {
    try {
      await loop.current?.start();
      setBlocked(false);
    } catch {
      setBlocked(true);
    }
  }
  return (
    <section aria-labelledby="new-orders-h" className="rounded-card border-2 border-amber-300 bg-amber-50 p-4 shadow-soft">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="new-orders-h" className="flex items-center gap-2 font-bold text-ink">
          <BellRing className="size-5 text-amber-600" aria-hidden /> طلبات جديدة ({orders.length})
        </h2>
        {blocked && <Button size="sm" variant="outline" onClick={enable}><Volume2 aria-hidden /> تفعيل الصوت</Button>}
      </div>
      <ul className="mt-3 space-y-2">
        {orders.map((o) => (
          <li key={o.id}>
            <Link href={`/provider/orders/${o.id}`} className="flex items-center justify-between gap-3 rounded-control bg-white px-3 py-2.5 hover:bg-canvas">
              <span className="min-w-0">
                <span className="block truncate font-semibold text-ink">{o.service_name}</span>
                <span className="block truncate text-xs text-muted">{o.property_name}</span>
              </span>
              {o.respond_by && <Countdown until={o.respond_by} expiredLabel="انتهت المهلة" className="shrink-0 font-bold text-amber-800" />}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
