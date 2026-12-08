import Image from "next/image";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import type { MediaImage } from "@/lib/site-media";

export function CtaBand({ image, cta }: { image: MediaImage; cta: { label: string; href: string } }) {
  return (
    <section className="px-4 pb-20 sm:px-6 sm:pb-28">
      <div className="relative isolate mx-auto max-w-6xl overflow-hidden rounded-card bg-jolt px-6 py-16 text-center sm:px-12">
        <Image src={image.src} alt="" fill sizes="(min-width: 1152px) 1152px, 100vw" className="-z-10 object-cover opacity-25 mix-blend-luminosity" />
        <h2 className="text-balance text-3xl font-bold text-white sm:text-4xl">جاهز تزيد دخل شاليهك؟</h2>
        <p className="mx-auto mt-4 max-w-xl text-white/85">انضم إلى Jolt وابدأ استقبال الحجوزات والطلبات من رابط واحد.</p>
        <Link href={cta.href} className={buttonVariants({ size: "lg", variant: "outline", className: "mt-8 border-white bg-white text-jolt hover:bg-white/90 hover:text-jolt-700" })}>
          {cta.label}
        </Link>
      </div>
    </section>
  );
}
