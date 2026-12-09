import type { Metadata } from "next";
import { requireOwnerProperty } from "@/lib/owner/current-property.server";
import { ManageHeader } from "@/components/owner/manage-header";
import { PhotoBoard } from "@/components/owner/photo-board";

export const metadata: Metadata = { title: "الصور" };

export default async function PhotosPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const { p: requested } = await searchParams;
  const { property: p, all } = await requireOwnerProperty(requested);
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <ManageHeader title="الصور" hint="الصورة الأولى تظهر أولاً بعد الغلاف" property={p} all={all} />
      <section className="rounded-card border border-line/70 bg-white p-5 shadow-soft sm:p-7">
        <PhotoBoard propertyId={p.id} submitted={p.status !== "draft"}
          images={p.images.map((i) => ({ id: i.id, url: i.url, isCover: i.isCover, caption: i.caption }))} />
      </section>
    </div>
  );
}
