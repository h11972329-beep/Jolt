"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { fileMyComplaint } from "@/lib/support/support.server";
import type { ComplaintState } from "@/lib/support/schemas";

export async function fileComplaint(_prev: ComplaintState, fd: FormData): Promise<ComplaintState> {
  await requireRole("provider");
  const r = await fileMyComplaint(fd);
  if (r.ok) revalidatePath("/provider/support");
  return r;
}
