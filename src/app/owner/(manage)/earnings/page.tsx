import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { loadFinance } from "@/lib/finance/data.server";
import { saveBankAccount, uploadBankDoc } from "@/app/finance/actions";
import { EarningsView } from "@/components/finance/earnings-view";

export const metadata: Metadata = { title: "الأرباح" };

export default async function EarningsPage() {
  await requireRole("owner");
  const finance = await loadFinance("owner");
  if (!finance) redirect("/owner");
  return <EarningsView finance={finance} save={saveBankAccount.bind(null, "owner")} upload={uploadBankDoc.bind(null, "owner")} />;
}
