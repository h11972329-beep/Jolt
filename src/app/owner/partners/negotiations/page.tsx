import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth/session.server";
import { listMyNegotiations } from "@/lib/negotiations/negotiations.server";
import { NegotiationList } from "@/components/negotiations/negotiation-list";
import { NegotiationTabs, parseNegotiationFilter } from "@/components/negotiations/negotiation-tabs";

export const metadata: Metadata = { title: "مفاوضاتي" };

export default async function MyNegotiationsPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  await requireRole("owner");
  const filter = parseNegotiationFilter((await searchParams).filter);
  const rows = await listMyNegotiations(filter);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/owner/partners" className="text-sm font-semibold text-jolt">← أسعار شركاء Jolt</Link>
      <h1 className="text-2xl font-bold text-ink">مفاوضاتي</h1>
      <NegotiationTabs base="/owner/partners/negotiations" current={filter} />
      <NegotiationList rows={rows} base="/owner/partners/negotiations" />
    </div>
  );
}
