import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session.server";
import { loadMyComplaints } from "@/lib/support/support.server";
import { MySupport } from "@/components/support/my-support";
import { fileComplaint } from "@/app/owner/support/actions";

export const metadata: Metadata = { title: "الدعم" };

export default async function SupportPage() {
  await requireRole("owner");
  return <MySupport rows={await loadMyComplaints()} submit={fileComplaint} />;
}
