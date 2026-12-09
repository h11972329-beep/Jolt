"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ServiceCard } from "@/components/orders/service-card";
import { OrderForm } from "@/components/orders/order-form";
import type { GuestService } from "@/lib/orders/data.server";
import type { OrderOtpState, OrderState } from "@/lib/orders/schemas";

type Props = {
  services: GuestService[];
  mode: "qr" | "booking";
  today: string;
  dateMin: string;
  dateMax: string;
  place: (prev: OrderState, fd: FormData) => Promise<OrderState>;
  sendOtp?: (prev: OrderOtpState, fd: FormData) => Promise<OrderOtpState>;
  onlineAvailable?: boolean;
};

/** Services grouped by category; «اطلب» opens the order form under the chosen one. */
export function ServiceMenu({ services, ...form }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const groups = new Map<string, GuestService[]>();
  for (const s of services) groups.set(s.category_name, [...(groups.get(s.category_name) ?? []), s]);
  return (
    <div className="space-y-6">
      {[...groups].map(([category, list]) => (
        <section key={category} aria-label={category} className="space-y-3">
          <h2 className="font-bold text-ink">{category}</h2>
          {list.map((s) => (
            <ServiceCard key={s.service_id} service={s}>
              <div className="border-t border-line/70 p-3">
                {open === s.service_id
                  ? <OrderForm key={s.service_id} service={s} {...form} />
                  : <Button variant="outline" className="w-full" onClick={() => setOpen(s.service_id)}>اطلب الخدمة</Button>}
              </div>
            </ServiceCard>
          ))}
        </section>
      ))}
    </div>
  );
}
