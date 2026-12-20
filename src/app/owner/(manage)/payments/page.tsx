import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session.server";
import { requireOwnerProperty } from "@/lib/owner/current-property.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { ManageHeader } from "@/components/owner/manage-header";
import { PaySettingsForm } from "@/components/owner/pay-settings-form";
import { bookingPayMode } from "@/lib/payments/available";
import { savePaySettings } from "./actions";

export const metadata: Metadata = { title: "طرق الدفع" };

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  await requireRole("owner");
  const { p: requested } = await searchParams;
  const { property: p, all } = await requireOwnerProperty(requested);
  const sb = await createServerSupabase();
  const [{ data: s }, { data: prop }, mode] = await Promise.all([
    sb.from("property_payment_settings").select("*").eq("property_id", p.id).maybeSingle(),
    sb.from("properties").select("license_approved_at").eq("id", p.id).maybeSingle(),
    bookingPayMode(),
  ]);
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <ManageHeader title="طرق الدفع" hint="اختر كيف يدفع ضيوفك، ويختار الضيف من بينها عند الحجز" property={p} all={all} />
      <PaySettingsForm action={savePaySettings.bind(null, p.id)} initial={{
        cash: s?.accept_cash ?? true, deposit: s?.accept_deposit ?? false, transfer: s?.accept_transfer ?? false, percent: s?.deposit_percent ?? 30,
        iban: s?.iban ?? "", beneficiary: s?.beneficiary ?? "", bank: s?.bank_name ?? "", platform: s?.accept_platform ?? false,
        licensed: !!prop?.license_approved_at, onlineOn: mode !== null,
      }} />
    </div>
  );
}
