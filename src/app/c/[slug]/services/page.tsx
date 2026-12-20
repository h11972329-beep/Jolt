import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ConciergeBell } from "lucide-react";
import { loadPublicProperty } from "@/lib/booking/public.server";
import { loadGuestServices } from "@/lib/orders/data.server";
import { todayRiyadh, addDays } from "@/lib/calendar/month";
import { ORDER_DAYS_AHEAD } from "@/lib/orders/time";
import { ServiceMenu } from "@/components/orders/service-menu";
import { paymentsAvailable } from "@/lib/payments/available";
import { placeQrOrder, sendOrderOtp } from "./actions";
import { ServiceDepositNotice } from "@/components/payments/service-deposit-notice";
import { loadServiceDeposits } from "@/lib/payments/service-deposit.server";

export const metadata: Metadata = { title: "الخدمات الإضافية", robots: { index: false, follow: false } };

/** Target of the printed in-chalet QR: any guest orders the chalet's extra services with their phone and an OTP. */
export default async function ServicesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = await loadPublicProperty(slug);
  if (!p) notFound();
  const [services, deposits] = await Promise.all([loadGuestServices(p.id), loadServiceDeposits(p.id)]);
  const depositItems = services.filter((sv) => deposits.has(sv.service_id)).map((sv) => ({ name: sv.name, amount: deposits.get(sv.service_id)! }));
  const today = todayRiyadh();
  return (
    <main className="mx-auto w-full max-w-xl flex-1 space-y-5 px-4 py-6">
      <header>
        <p className="text-sm text-muted">{p.name}</p>
        <h1 className="text-2xl font-bold text-ink">الخدمات الإضافية</h1>
        <p className="mt-1 text-sm text-muted">اطلب ما يزيد متعة إقامتك، ويصلك إلى الشاليه.</p>
      </header>
      {services.length === 0 ? (
        <div className="flex flex-col items-center rounded-card border border-line/70 bg-white px-4 py-12 text-center shadow-soft">
          <ConciergeBell className="size-10 text-jolt" aria-hidden />
          <p className="mt-3 font-bold text-ink">الخدمات غير متاحة حالياً</p>
          <p className="mt-1 text-sm text-muted">لا توجد خدمات يمكن طلبها لهذا الشاليه الآن.</p>
        </div>
      ) : (
        <>
        <ServiceDepositNotice items={depositItems} />
        <ServiceMenu services={services} mode="qr" today={today} dateMin={today} dateMax={addDays(today, ORDER_DAYS_AHEAD)}
          onlineAvailable={await paymentsAvailable()}
          place={placeQrOrder.bind(null, p.id)} sendOtp={sendOrderOtp} />
        </>
      )}
    </main>
  );
}
