"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { uploadPhotos } from "@/components/owner/photo-uploader";
import { addServiceImage, removeServiceImage } from "@/app/provider/services/actions";
import { MAX_SERVICE_PHOTOS } from "@/lib/provider/schemas";

export function ServicePhotos({ serviceId, images }: { serviceId: string; images: { id: string; url: string }[] }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string>();
  const [busy, start] = useTransition();

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    const room = MAX_SERVICE_PHOTOS - images.length;
    const list = [...files].slice(0, room);
    setError(files.length > room ? `يمكنك إضافة ${MAX_SERVICE_PHOTOS} صور كحد أقصى` : undefined);
    const failed = await uploadPhotos(
      { bucket: "service-images", folder: serviceId, register: (path) => addServiceImage(serviceId, path) },
      list, (done, total) => setUploading({ done, total }),
    );
    if (failed) setError(failed);
    setUploading(null);
    if (fileRef.current) fileRef.current.value = "";
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">{images.length} من {MAX_SERVICE_PHOTOS} صور · الصورة الأولى هي الغلاف. أضف صورة واحدة على الأقل.</p>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(ev) => onFiles(ev.target.files)} data-testid="service-photo-input" />
        <Button type="button" onClick={() => fileRef.current?.click()} loading={!!uploading} disabled={images.length >= MAX_SERVICE_PHOTOS}>
          <ImagePlus aria-hidden /> {uploading ? `جارٍ الرفع ${uploading.done}/${uploading.total}` : "إضافة صور"}
        </Button>
      </div>
      {error && <FieldError>{error}</FieldError>}
      {images.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {images.map((img, i) => (
            <li key={img.id} className="relative overflow-hidden rounded-control border border-line">
              {/* eslint-disable-next-line @next/next/no-img-element -- public storage URL, already resized */}
              <img src={img.url} alt={`صورة ${i + 1}`} className="aspect-[4/3] w-full object-cover" loading="lazy" />
              {i === 0 && <span className="absolute start-2 top-2 rounded-full bg-jolt px-2 py-0.5 text-xs font-semibold text-white">الغلاف</span>}
              <Button type="button" size="sm" variant="outline" className="absolute bottom-2 end-2 bg-white/90 text-danger" disabled={busy}
                aria-label={`حذف الصورة ${i + 1}`} onClick={() => start(async () => {
                  const r = await removeServiceImage(serviceId, img.id);
                  setError(r.ok ? undefined : r.errors?.form);
                  router.refresh();
                })}>
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
