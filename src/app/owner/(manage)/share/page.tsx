import type { Metadata } from "next";
import { requireOwnerProperty, loadShare } from "@/lib/owner/current-property.server";
import { siteUrl } from "@/lib/site-url";
import { ManageHeader } from "@/components/owner/manage-header";
import { SharePanel } from "@/components/owner/share-panel";

export const metadata: Metadata = { title: "المشاركة" };

export default async function SharePage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const { p: requested } = await searchParams;
  const { property: p, all } = await requireOwnerProperty(requested);
  const info = await loadShare(p);
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <ManageHeader title="المشاركة" hint="الرابط ورموز QR" property={p} all={all} />
      <SharePanel base={siteUrl()} info={info} />
    </div>
  );
}
