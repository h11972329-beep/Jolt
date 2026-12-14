"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { ImagePlus, Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { uploadPhotos } from "@/components/owner/photo-uploader";
import { addProductPhoto, makeCoverPhoto, removeProductPhoto } from "@/app/supplier/products/actions";
import type { ProductImage } from "@/lib/supplier/products.server";

/** Up to 10 photos; the first is the cover. */
export function ProductPhotos({ productId, supplierId, images }: { productId: string; supplierId: string; images: ProductImage[] }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, start] = useTransition();
  const left = 10 - images.length;

  async function onFiles(list: FileList | null) {
    if (!list?.length) return;
    const files = Array.from(list).slice(0, left);
    const failed = await uploadPhotos({ bucket: "supplier-media", folder: `${supplierId}/${productId}`, register: (p) => addProductPhoto(productId, p) },
      files, (d, t) => setProgress(d < t ? `جارٍ الرفع ${d + 1} من ${t}` : undefined));
    setProgress(undefined);
    setError(failed);
    if (fileRef.current) fileRef.current.value = "";
    router.refresh();
  }
  const act = (fn: () => Promise<{ ok: boolean; errors?: { form?: string } }>) => start(async () => {
    const r = await fn();
    setError(r.ok ? undefined : r.errors?.form);
    router.refresh();
  });

  return (
    <div className="space-y-3">
      {images.length === 0 && <p className="text-sm text-muted">أضف صورة واحدة على الأقل. الصورة الأولى هي صورة الغلاف.</p>}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {images.map((img, i) => (
          <li key={img.path} className="overflow-hidden rounded-control border border-line bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element -- public storage URL, already resized */}
            <img src={img.url} alt={i === 0 ? "صورة الغلاف" : `صورة ${i + 1}`} className="aspect-square w-full object-cover" />
            <div className="flex items-center justify-between gap-1 p-1.5">
              {i === 0 ? <span className="px-1 text-xs font-semibold text-jolt">الغلاف</span> : (
                <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => act(() => makeCoverPhoto(productId, img.path))}>
                  <Star aria-hidden /> غلاف
                </Button>
              )}
              <Button type="button" size="sm" variant="ghost" className="text-danger" disabled={busy} aria-label={`حذف الصورة ${i + 1}`}
                onClick={() => act(() => removeProductPhoto(productId, img.path))}><Trash2 aria-hidden /></Button>
            </div>
          </li>
        ))}
      </ul>
      <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(ev) => onFiles(ev.target.files)} data-testid="photos-input" />
      {left > 0 && (
        <Button type="button" variant="outline" loading={!!progress} onClick={() => fileRef.current?.click()}>
          <ImagePlus aria-hidden /> إضافة صور ({left} متبقية)
        </Button>
      )}
      {progress && <p className="text-sm text-muted" aria-live="polite">{progress}</p>}
      {error && <FieldError>{error}</FieldError>}
    </div>
  );
}
