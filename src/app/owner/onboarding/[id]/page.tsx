import { notFound, redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { loadProperty } from "@/lib/onboarding/data.server";
import { firstIncompleteStep } from "@/lib/onboarding/steps";

export default async function ResumeProperty({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("owner");
  const { id } = await params;
  const p = await loadProperty(id);
  if (!p) notFound();
  const step = p.status === "draft" ? firstIncompleteStep(p.snapshot) : null;
  redirect(`/owner/onboarding/${id}/${step ?? "review"}`);
}
