"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import {
  DndContext, KeyboardSensor, PointerSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronLeft, ChevronRight, Eye, GripVertical, ImagePlus, Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FieldError } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import { MAX_PHOTOS, MIN_PHOTOS } from "@/lib/onboarding/steps";
import { propertyPhotos, uploadPhotos } from "@/components/owner/photo-uploader";
import { registerImage, removeImage, setCover } from "@/app/owner/onboarding/actions";
import { reorderImages, updateCaption } from "@/app/owner/(manage)/actions";

export type BoardImage = { id: string; url: string; isCover: boolean; caption: string | null };
type Result = { ok: boolean; errors?: Record<string, string> };

export function PhotoBoard({ propertyId, images, submitted }: { propertyId: string; images: BoardImage[]; submitted: boolean }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [order, setOrder] = useState(images);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string>();
  const [confirm, setConfirm] = useState<BoardImage | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [busy, start] = useTransition();
  // Server data replaces the local (optimistic) order whenever it changes.
  const [seen, setSeen] = useState(images);
  if (seen !== images) {
    setSeen(images);
    setOrder(images);
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const pos = (id: string | number) => order.findIndex((i) => i.id === id) + 1;

  function run(fn: () => Promise<Result>, onFail?: () => void) {
    start(async () => {
      const r = await fn();
      if (!r.ok) {
        setError(r.errors?.form ?? r.errors?.caption ?? "تعذر الحفظ، حاول مرة أخرى");
        onFail?.();
      } else setError(undefined);
      router.refresh();
    });
  }

  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const prev = order;
    const next = arrayMove(order, pos(e.active.id) - 1, pos(e.over.id) - 1);
    setOrder(next);
    run(() => reorderImages(propertyId, next.map((i) => i.id)), () => setOrder(prev));
  }

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    const room = MAX_PHOTOS - order.length;
    const list = [...files].slice(0, room);
    setError(files.length > room ? `يمكنك إضافة ${MAX_PHOTOS} صورة كحد أقصى` : undefined);
    const failed = await uploadPhotos(propertyPhotos(propertyId, (path) => registerImage(propertyId, path)), list, (done, total) => setUploading({ done, total }));
    if (failed) setError(failed);
    setUploading(null);
    if (fileRef.current) fileRef.current.value = "";
    router.refresh();
  }

  const minNote = submitted ? `يجب أن تبقى ${MIN_PHOTOS} صور على الأقل لأن شاليهك أُرسل للمراجعة.` : `أضف ${MIN_PHOTOS} صور على الأقل.`;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">{order.length} من {MAX_PHOTOS} صورة · اسحب الصور من المقبض لترتيبها. {minNote}</p>
        <div className="flex gap-2">
          <Button type="button" variant="outline" disabled={!order.length} onClick={() => setPreview(0)}><Eye aria-hidden /> معاينة</Button>
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(ev) => onFiles(ev.target.files)} data-testid="photo-input" />
          <Button type="button" onClick={() => fileRef.current?.click()} loading={!!uploading} disabled={order.length >= MAX_PHOTOS}>
            <ImagePlus aria-hidden /> {uploading ? `جارٍ الرفع ${uploading.done}/${uploading.total}` : "إضافة صور"}
          </Button>
        </div>
      </div>
      {error && <FieldError>{error}</FieldError>}

      <DndContext
        sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}
        accessibility={{
          screenReaderInstructions: { draggable: "للترتيب: اضغط مسافة لالتقاط الصورة، ثم الأسهم لتحريكها، ثم مسافة لإفلاتها، أو Escape للإلغاء." },
          announcements: {
            onDragStart: ({ active }) => `التقطت الصورة ${pos(active.id)}`,
            onDragOver: ({ active, over }) => (over ? `الصورة ${pos(active.id)} فوق الموضع ${pos(over.id)}` : ""),
            onDragEnd: ({ over }) => (over ? `أُفلتت في الموضع ${pos(over.id)}` : "أُلغي الترتيب"),
            onDragCancel: () => "أُلغي الترتيب",
          },
        }}
      >
        <SortableContext items={order.map((i) => i.id)} strategy={rectSortingStrategy}>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3" data-testid="photo-grid">
            {order.map((img, i) => (
              <SortablePhoto
                key={img.id} img={img} index={i} busy={busy}
                onCover={() => run(() => setCover(propertyId, img.id))}
                onDelete={() => setConfirm(img)}
                onCaption={(text) => run(async () => {
                  const r = await updateCaption(propertyId, img.id, text);
                  if (r.ok) toast.success("حُفظ الوصف");
                  return r;
                })}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>

      <Dialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent>
          <DialogTitle>حذف الصورة؟</DialogTitle>
          <DialogDescription>ستُحذف الصورة نهائياً من صفحة الشاليه.</DialogDescription>
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirm(null)}>إلغاء</Button>
            <Button variant="danger" onClick={() => {
              const img = confirm;
              setConfirm(null);
              if (img) run(() => removeImage(propertyId, img.id));
            }}>حذف</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Gallery images={order} index={preview} onIndex={setPreview} />
    </div>
  );
}

function SortablePhoto({ img, index, busy, onCover, onDelete, onCaption }: {
  img: BoardImage; index: number; busy: boolean; onCover: () => void; onDelete: () => void; onCaption: (text: string) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: img.id });
  const [caption, setCaption] = useState(img.caption ?? "");
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`relative overflow-hidden rounded-control border border-line bg-white ${isDragging ? "z-10 shadow-lift" : ""}`}>
      <div className="relative">
        {/* eslint-disable-next-line @next/next/no-img-element -- public storage URL, already resized */}
        <img src={img.url} alt={img.caption ?? `صورة ${index + 1}`} className="aspect-[4/3] w-full object-cover" loading="lazy" />
        <button ref={setActivatorNodeRef} type="button" {...attributes} {...listeners} aria-label={`اسحب لترتيب الصورة ${index + 1}`}
          className="absolute end-2 top-2 grid size-9 cursor-grab touch-none place-items-center rounded-full bg-white/90 text-ink shadow-soft active:cursor-grabbing">
          <GripVertical className="size-4" aria-hidden />
        </button>
        {img.isCover && <span className="absolute start-2 top-2 rounded-full bg-jolt px-2 py-0.5 text-xs font-semibold text-white">الغلاف</span>}
        <div className="absolute inset-x-2 bottom-2 flex justify-between">
          <Button type="button" size="sm" variant="outline" className="bg-white/90" disabled={img.isCover || busy}
            aria-label="اجعلها صورة الغلاف" aria-pressed={img.isCover} onClick={onCover}>
            <Star aria-hidden className={img.isCover ? "fill-current text-amber-500" : ""} />
          </Button>
          <Button type="button" size="sm" variant="outline" className="bg-white/90 text-danger" disabled={busy} aria-label="حذف الصورة" onClick={onDelete}>
            <Trash2 aria-hidden />
          </Button>
        </div>
      </div>
      <label className="block p-2">
        <span className="sr-only">وصف الصورة {index + 1}</span>
        <input
          value={caption} maxLength={140} placeholder="وصف قصير (اختياري)"
          onChange={(e) => setCaption(e.target.value)}
          onBlur={() => { if (caption.trim() !== (img.caption ?? "")) onCaption(caption); }}
          className="h-9 w-full rounded-[10px] border border-line px-2.5 text-sm focus:border-jolt focus:outline-none"
        />
        <span className="mt-1 block text-end text-[11px] text-muted" aria-hidden>{caption.length}/140</span>
      </label>
    </li>
  );
}

function Gallery({ images, index, onIndex }: { images: BoardImage[]; index: number | null; onIndex: (i: number | null) => void }) {
  const open = index !== null && images.length > 0;
  const i = index ?? 0;
  const go = (d: number) => onIndex((i + d + images.length) % images.length);
  const touch = useRef<number | null>(null);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onIndex(null)}>
      <DialogContent className="max-w-3xl bg-navy p-3 text-white sm:p-4" onKeyDown={(e) => {
        if (e.key === "ArrowLeft") go(1);
        if (e.key === "ArrowRight") go(-1);
      }}>
        <DialogTitle className="text-white">معاينة الصور</DialogTitle>
        <DialogDescription className="text-white/70">{i + 1} من {images.length}</DialogDescription>
        {open && (
          <figure className="mt-3"
            onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
            onTouchEnd={(e) => {
              if (touch.current === null) return;
              const dx = e.changedTouches[0].clientX - touch.current;
              if (Math.abs(dx) > 40) go(dx > 0 ? 1 : -1);
              touch.current = null;
            }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- public storage URL */}
            <img src={images[i].url} alt={images[i].caption ?? ""} className="max-h-[65vh] w-full rounded-control object-contain" />
            {images[i].caption && <figcaption className="mt-2 text-center text-sm">{images[i].caption}</figcaption>}
          </figure>
        )}
        <div className="mt-3 flex justify-between">
          <Button variant="outline" size="sm" onClick={() => go(-1)} aria-label="السابقة"><ChevronRight aria-hidden /></Button>
          <Button variant="outline" size="sm" onClick={() => go(1)} aria-label="التالية"><ChevronLeft aria-hidden /></Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
