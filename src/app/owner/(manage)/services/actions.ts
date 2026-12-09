"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { providerErrorMessage } from "@/lib/provider/errors";

/** Shows or hides one service on the chalet page; the database checks plan, city and the service itself. */
export async function toggleService(propertyId: string, serviceId: string, enabled: boolean): Promise<{ ok: boolean; message?: string }> {
  await requireRole("owner");
  const uuid = /^[0-9a-f-]{36}$/i;
  if (!uuid.test(propertyId) || !uuid.test(serviceId)) return { ok: false, message: "طلب غير صالح" };
  const sb = await createServerSupabase();
  const { error } = await sb.from("property_services")
    .upsert({ property_id: propertyId, service_id: serviceId, enabled }, { onConflict: "property_id,service_id" });
  if (error) return { ok: false, message: providerErrorMessage(error) };
  revalidatePath("/owner/services");
  return { ok: true };
}
