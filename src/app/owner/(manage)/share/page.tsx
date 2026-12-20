import type { Metadata } from "next";
import { requireOwnerProperty, loadShare } from "@/lib/owner/current-property.server";
import { siteUrl } from "@/lib/site-url";
import { ManageHeader } from "@/components/owner/manage-header";
import { GrowTabs } from "@/components/owner/grow-tabs";
import { SharePanel } from "@/components/owner/share-panel";

export const metadata: Metadata = { title: "زد أرباحك" };

export default async function SharePage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const { p: requested } = await searchParams;
  const { property: p, all } = await requireOwnerProperty(requested);
  const info = await loadShare(p);
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <ManageHeader title="زد أرباحك" hint="شارك رابط شاليهك ورموز QR لتصلك حجوزات أكثر" property={p} all={all} />
      <GrowTabs current="share" property={p.id} />
      <SharePanel base={siteUrl()} info={info} />
    </div>
  );
}
