"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { ArrowLeft, ArrowRight, ImagePlus, Star, Trash2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FieldError } from "@/components/ui/input";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { MAX_PHOTOS, MIN_PHOTOS } from "@/lib/onboarding/steps";
import { MAX_UPLOAD_BYTES, resizeToWebp } from "@/components/onboarding/image-resize";
import { registerImage, removeImage, setCover } from "@/app/owner/onboarding/actions";
import type { PropertyImage } from "@/lib/onboarding/data.server";

export function PhotosManager({ propertyId, images, backHref, nextHref }: {
  propertyId: string; images: PropertyImage[]; backHref: string; nextHref: string;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string>();
  const [confirm, setConfirm] = useState<PropertyImage | null>(null);
  const [busy, startTransition] = useTransition();
  const room = MAX_PHOTOS - images.length;

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setError(undefined);
    const list = [...files].slice(0, room);
    if (files.length > room) setError(`يمكنك إضافة ${MAX_PHOTOS} صورة كحد أقصى`);
    const sb = createBrowserSupabase();
    setUploading({ done: 0, total: list.length });
    for (const [i, file] of list.entries()) {
      try {
        if (!file.type.startsWith("image/")) throw new Error("type");
        if (file.size > 20 * 1024 * 1024) throw new Error("size");
        const blob = await resizeToWebp(file);
        if (blob.size > MAX_UPLOAD_BYTES) throw new Error("size");
        const path = `${propertyId}/${crypto.randomUUID()}.webp`;
        const up = await sb.storage.from("property-images").upload(path, blob, { contentType: "image/webp" });
        if (up.error) throw up.error;
        const r = await registerImage(propertyId, path);
        if (!r.ok) {
          await sb.storage.from("property-images").remove([path]);
          throw new Error(r.errors?.form ?? "register");
        }
      } catch (err) {
        const m = err instanceof Error ? err.message : "";
        setError(m === "type" ? `«${file.name}» ليس صورة` : m === "size" ? `«${file.name}» كبيرة جداً` : `تعذر رفع «${file.name}»، حاول مرة أخرى`);
      }
      setUploading({ done: i + 1, total: list.length });
    }
    setUploading(null);
    if (fileRef.current) fileRef.current.value = "";
    router.refresh();
  }

  function act(fn: () => Promise<{ ok: boolean; errors?: Record<string, string> }>) {
    startTransition(async () => {
      const r = await fn();
      if (!r.ok) setError(r.errors?.form ?? "تعذر الحفظ، حاول مرة أخرى");
      router.refresh();
    });
  }

  const enough = images.length >= MIN_PHOTOS;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {images.length} من {MAX_PHOTOS} صورة · {enough ? "اختر صورة الغلاف بالنجمة" : `أضف ${MIN_PHOTOS - images.length} صور على الأقل`}
        </p>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(ev) => onFiles(ev.target.files)} data-testid="photo-input" />
        <Button type="button" onClick={() => fileRef.current?.click()} loading={!!uploading} disabled={room <= 0}>
          <ImagePlus aria-hidden /> {uploading ? `جارٍ الرفع ${uploading.done}/${uploading.total}` : "إضافة صور"}
        </Button>
      </div>
      {error && <FieldError>{error}</FieldError>}

      {images.length === 0 ? (
        <button type="button" onClick={() => fileRef.current?.click()}
          className="grid w-full place-items-center gap-2 rounded-card border-2 border-dashed border-line bg-canvas p-10 text-sm text-muted hover:border-jolt hover:text-jolt">
          <ImagePlus className="size-8" aria-hidden />
          اسحب أو اختر صور الشاليه: المسبح، الجلسات، الغرف، الواجهة
        </button>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {images.map((img) => (
            <li key={img.id} className="group relative overflow-hidden rounded-control border border-line bg-canvas">
              {/* eslint-disable-next-line @next/next/no-img-element -- public storage URL, already resized */}
              <img src={img.url} alt="" className="aspect-[4/3] w-full object-cover" loading="lazy" />
              {img.isCover && <span className="absolute start-2 top-2 rounded-full bg-jolt px-2 py-0.5 text-xs font-semibold text-white">الغلاف</span>}
              <div className="absolute inset-x-2 bottom-2 flex justify-between">
                <Button type="button" size="sm" variant="outline" className="bg-white/90" disabled={img.isCover || busy}
                  aria-label="اجعلها صورة الغلاف" aria-pressed={img.isCover} onClick={() => act(() => setCover(propertyId, img.id))}>
                  <Star aria-hidden className={img.isCover ? "fill-current text-amber-500" : ""} />
                </Button>
                <Button type="button" size="sm" variant="outline" className="bg-white/90 text-danger" disabled={busy}
                  aria-label="حذف الصورة" onClick={() => setConfirm(img)}>
                  <Trash2 aria-hidden />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent>
          <DialogTitle>حذف الصورة؟</DialogTitle>
          <DialogDescription>ستُحذف الصورة نهائياً من صفحة الشاليه.</DialogDescription>
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirm(null)}>إلغاء</Button>
            <Button variant="danger" loading={busy} onClick={() => {
              const img = confirm;
              setConfirm(null);
              if (img) act(() => removeImage(propertyId, img.id));
            }}>حذف</Button>
          </div>
        </DialogContent>
      </Dialog>

      <div className="flex items-center justify-between gap-3 border-t border-line/70 pt-5">
        <Link href={backHref} className={buttonVariants({ variant: "ghost" })}><ArrowRight aria-hidden /> السابق</Link>
        {enough ? (
          <Link href={nextHref} className={buttonVariants({ size: "lg" })}>متابعة <ArrowLeft aria-hidden /></Link>
        ) : (
          <Button type="button" size="lg" disabled>متابعة <ArrowLeft aria-hidden /></Button>
        )}
      </div>
    </div>
  );
}
