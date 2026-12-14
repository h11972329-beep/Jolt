import { requireRole } from "@/lib/auth/session.server";
import { AppShell } from "@/components/app/app-shell";
import { OwnerNav } from "@/components/app/owner-nav";
import { ProviderNav } from "@/components/app/provider-nav";
import { AdminNav } from "@/components/app/admin-nav";
import { SupplierNav } from "@/components/app/supplier-nav";
import type { Area } from "@/lib/auth/roles";

/** Request-time gate for a signed-in area; nothing inside renders until the role check passes. */
export async function AreaGate({ area, children }: { area: Area; children: React.ReactNode }) {
  const user = await requireRole(area);
  const nav = { owner: <OwnerNav />, provider: <ProviderNav />, supplier: <SupplierNav />, admin: <AdminNav /> }[area];
  return <AppShell area={area} name={user.fullName} nav={nav}>{children}</AppShell>;
}
