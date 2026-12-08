import Image from "next/image";
import Link from "next/link";
import { CalendarCheck2, QrCode, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import type { MediaImage } from "@/lib/site-media";

export function Hero({ image, cta, comingSoon }: { image: MediaImage; cta: { label: string; href: string }; comingSoon: boolean }) {
  return (
    <section className="relative isolate overflow-hidden bg-navy">
      <Image src={image.src} alt={image.alt} fill priority sizes="100vw" className="-z-10 object-cover" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-l from-navy/95 via-navy/75 to-navy/30" aria-hidden />
      <div className="mx-auto flex min-h-[78svh] max-w-6xl flex-col justify-center px-4 py-20 sm:px-6">
        <div className="max-w-2xl">
          {comingSoon && <Badge tone="gold" className="mb-5">قريباً — سجّل اهتمامك الآن</Badge>}
          <h1 className="text-balance text-4xl font-bold leading-[1.25] text-white sm:text-5xl lg:text-6xl">
            إدارة شاليهك أصبحت أسهل — زد دخلك واربط مع خدماتنا
          </h1>
          <p className="mt-6 max-w-xl text-pretty text-lg leading-8 text-white/85">
            صفحة حجز خاصة لشاليهك، تقويم ذكي، وخدمات إضافية تزيد دخلك مع كل حجز
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Link href={cta.href} className={buttonVariants({ size: "lg" })}>{cta.label}</Link>
            <Link
              href="#how"
              className={buttonVariants({ size: "lg", variant: "outline", className: "border-white/40 bg-white/10 text-white backdrop-blur hover:border-white hover:bg-white/15 hover:text-white" })}
            >
              اكتشف كيف تعمل المنصة
            </Link>
          </div>
          <ul className="mt-10 flex flex-wrap gap-x-6 gap-y-3 text-sm text-white/80">
            <li className="flex items-center gap-2"><CalendarCheck2 className="size-4 text-white" aria-hidden /> حجوزات بلا تداخل</li>
            <li className="flex items-center gap-2"><QrCode className="size-4 text-white" aria-hidden /> QR داخل الشاليه</li>
            <li className="flex items-center gap-2"><Wallet className="size-4 text-white" aria-hidden /> عمولة على كل خدمة</li>
          </ul>
        </div>
      </div>
    </section>
  );
}
