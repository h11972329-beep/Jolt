"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Copy, Eye, FileDown, ImageDown, MessageCircle, TriangleAlert } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";
import { bookingUrl, servicesUrl, shareText, whatsappShareUrl } from "@/lib/share/links";
import { canvasToPdf, canvasToPng, download, renderQrCard } from "@/components/owner/qr-card";
import type { ShareInfo } from "@/lib/owner/current-property.server";

export function SharePanel({ base, info }: { base: string; info: ShareInfo }) {
  const link = bookingUrl(base, info.slug);
  const live = info.status === "active" && info.bookingsEnabled;
  // The slug locks when the property is submitted; before that, printed codes could point at a dead link.
  const draft = info.status === "draft";
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      toast.success("تم النسخ");
    } catch {
      toast.error("تعذر النسخ، انسخ الرابط يدوياً");
    }
  }
  return (
    <div className="space-y-6">
      {!live && (
        <p role="status" className="flex items-start gap-2 rounded-control bg-amber-50 px-4 py-3 text-sm text-ink">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
          {draft
            ? "الرابط يعمل بعد اعتماد الشاليه وتفعيل الحجوزات، وقد يتغير ما دام الشاليه مسودة. أرسل الشاليه للمراجعة ليثبت الرابط ثم اطبع الرموز."
            : "الرابط يعمل بعد اعتماد الشاليه وتفعيل الحجوزات. الرابط ثابت، ويمكنك تجهيز الرموز وطباعتها من الآن."}
        </p>
      )}
      <section aria-labelledby="link-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
        <h2 id="link-h" className="font-bold text-ink">رابط صفحة الحجز</h2>
        <p className="mt-1 text-sm text-muted">ضعه في وصف حساب واتساب للأعمال، أو أرسله للعملاء مباشرة.</p>
        <div dir="ltr" className="mt-3 truncate rounded-control border border-line bg-canvas px-4 py-3 text-start text-sm font-medium text-ink" data-testid="share-link">{link}</div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" onClick={copy}><Copy aria-hidden /> نسخ</Button>
          <a href={whatsappShareUrl(shareText(info.name, link))} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "success" })}>
            <MessageCircle aria-hidden /> مشاركة عبر واتساب
          </a>
          <span aria-disabled="true" className={buttonVariants({ variant: "outline", className: "pointer-events-none opacity-55" })}>
            <Eye aria-hidden /> معاينة صفحة العميل <span className="rounded-full bg-ink/5 px-2 text-[10px]">قريباً</span>
          </span>
        </div>
      </section>
      <div className="grid gap-4 md:grid-cols-2">
        <QrBlock kind="booking" title="رمز الحجز" hint="للمطبوعات واللوحات وحسابات التواصل." url={link} name={info.name} slug={info.slug} draft={draft}
          card={{ heading: "احجز إقامتك مباشرة", subtitle: "امسح الرمز بكاميرا الجوال" }} />
        <QrBlock kind="services" title="رمز الخدمات داخل الشاليه" hint="اطبعه وضعه داخل الشاليه ليطلب ضيوفك الخدمات الإضافية."
          url={servicesUrl(base, info.slug)} name={info.name} slug={info.slug} disabled={!info.marketplace} draft={draft}
          card={{ heading: "خدمات إضافية لإقامتك", subtitle: "امسح الرمز لطلب الخدمات أثناء إقامتك" }} />
      </div>
    </div>
  );
}

function QrBlock({ kind, title, hint, url, name, slug, card, disabled = false, draft = false }: {
  kind: "booking" | "services"; title: string; hint: string; url: string; name: string; slug: string;
  card: { heading: string; subtitle: string }; disabled?: boolean; draft?: boolean;
}) {
  const [src, setSrc] = useState<string>();
  const [busy, setBusy] = useState<"png" | "pdf" | null>(null);
  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(url, { errorCorrectionLevel: "M", margin: 1, width: 480, color: { dark: "#0B1E5B", light: "#FFFFFF" } })
      .then((d) => { if (alive) setSrc(d); });
    return () => { alive = false; };
  }, [url]);

  async function save(fmt: "png" | "pdf") {
    setBusy(fmt);
    try {
      const canvas = await renderQrCard({ ...card, title: name, url });
      const blob = fmt === "png" ? await canvasToPng(canvas) : await canvasToPdf(canvas);
      download(blob, `jolt-${slug}-${kind}.${fmt}`);
    } catch {
      toast.error("تعذر تجهيز الملف، حاول مرة أخرى");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby={`qr-${kind}`} data-qr={kind}
      className={`rounded-card border border-line/70 bg-white p-5 shadow-soft ${disabled ? "opacity-70" : ""}`}>
      <h2 id={`qr-${kind}`} className="font-bold text-ink">{title}</h2>
      <p className="mt-1 text-sm text-muted">{hint}</p>
      <div className="mx-auto mt-4 grid aspect-square w-48 place-items-center rounded-control border border-line bg-white p-2">
        {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL */}
        {src && !disabled ? <img src={src} alt={`${title}: ${url}`} className="size-full" /> : <span className="text-xs text-muted">{disabled ? "متاح في خطة بريميوم" : "…"}</span>}
      </div>
      {disabled ? (
        <p className="mt-4 text-center text-sm text-muted">رمز الخدمات متاح في خطة بريميوم التي تشمل سوق الخدمات والعمولات.</p>
      ) : draft ? (
        <p className="mt-4 text-center text-sm text-muted">أرسل الشاليه للمراجعة أولاً ليثبت الرابط، ثم حمّل الرمز للطباعة.</p>
      ) : (
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Button type="button" variant="outline" size="sm" loading={busy === "png"} onClick={() => save("png")}><ImageDown aria-hidden /> تحميل PNG</Button>
          <Button type="button" variant="outline" size="sm" loading={busy === "pdf"} onClick={() => save("pdf")}><FileDown aria-hidden /> تحميل PDF</Button>
        </div>
      )}
    </section>
  );
}
