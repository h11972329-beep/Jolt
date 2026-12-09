"use client";
import Image from "next/image";
import { useState } from "react";
import { ChevronLeft, ChevronRight, Images } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

/** Swipeable photo strip; tapping opens a full view with captions. */
export function Gallery({ name, images }: { name: string; images: { url: string; caption: string | null }[] }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!images.length) return null;
  const alt = (i: number) => images[i].caption || `${name} — صورة ${i + 1}`;
  const step = (d: number) => setOpen((o) => (o === null ? o : (o + d + images.length) % images.length));
  return (
    <div className="relative">
      <ul className="flex snap-x snap-mandatory gap-2 overflow-x-auto rounded-card [scrollbar-width:none] sm:grid sm:grid-cols-4 sm:grid-rows-2 sm:overflow-visible">
        {images.slice(0, 5).map((img, i) => (
          <li key={img.url} className={`relative aspect-[4/3] w-[85%] shrink-0 snap-center overflow-hidden rounded-card sm:w-auto ${i === 0 ? "sm:col-span-2 sm:row-span-2" : ""}`}>
            <button type="button" onClick={() => setOpen(i)} className="block size-full" aria-label={`عرض ${alt(i)}`}>
              <Image src={img.url} alt={alt(i)} fill sizes={i === 0 ? "(min-width: 640px) 50vw, 85vw" : "(min-width: 640px) 25vw, 85vw"}
                priority={i === 0} className="object-cover" />
            </button>
          </li>
        ))}
      </ul>
      {images.length > 1 && (
        <button type="button" onClick={() => setOpen(0)}
          className="absolute bottom-3 start-3 flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-xs font-semibold text-ink shadow-soft">
          <Images className="size-4" aria-hidden /> كل الصور ({images.length})
        </button>
      )}
      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-w-3xl p-3 sm:p-4">
          {open !== null && (
            <>
              <DialogTitle className="sr-only">{alt(open)}</DialogTitle>
              <div className="relative aspect-[4/3] overflow-hidden rounded-control bg-canvas">
                <Image src={images[open].url} alt={alt(open)} fill sizes="(min-width: 768px) 48rem, 100vw" className="object-contain" />
              </div>
              <div className="mt-3 flex items-center justify-between gap-3">
                <button type="button" onClick={() => step(-1)} aria-label="الصورة السابقة" className="rounded-full p-2 hover:bg-ink/5"><ChevronRight className="size-5" aria-hidden /></button>
                <p className="min-w-0 flex-1 truncate text-center text-sm text-ink">{images[open].caption ?? `${open + 1} / ${images.length}`}</p>
                <button type="button" onClick={() => step(1)} aria-label="الصورة التالية" className="rounded-full p-2 hover:bg-ink/5"><ChevronLeft className="size-5" aria-hidden /></button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
