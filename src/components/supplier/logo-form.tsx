"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { uploadPhotos } from "@/components/owner/photo-uploader";
import { setSupplierLogo } from "@/app/supplier/settings/actions";

export function LogoForm({ supplierId, url }: { supplierId: string; url: string | null }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, start] = useTransition();

  async function onFile(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    const failed = await uploadPhotos({ bucket: "supplier-media", folder: `${supplierId}/logo`, register: (path) => setSupplierLogo(path) },
      [files[0]], () => {});
    setError(failed);
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      {url
        // eslint-disable-next-line @next/next/no-img-element -- public storage URL, already resized
        ? <img src={url} alt="شعار المتجر" className="size-20 rounded-control border border-line object-contain" />
        : <div className="flex size-20 items-center justify-center rounded-control border border-dashed border-line text-xs text-muted">لا شعار</div>}
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(ev) => onFile(ev.target.files)} data-testid="logo-input" />
      <Button type="button" variant="outline" onClick={() => fileRef.current?.click()} loading={uploading}>
        <ImagePlus aria-hidden /> {url ? "تغيير الشعار" : "رفع شعار"}
      </Button>
      {url && (
        <Button type="button" variant="ghost" className="text-danger" disabled={busy} onClick={() => start(async () => {
          const r = await setSupplierLogo(null);
          setError(r.ok ? undefined : r.errors?.form);
          router.refresh();
        })}><Trash2 aria-hidden /> حذف</Button>
      )}
      {error && <FieldError>{error}</FieldError>}
    </div>
  );
}
