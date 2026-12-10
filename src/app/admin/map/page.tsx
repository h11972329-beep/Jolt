import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { mapPoints, type RawMapPoints } from "@/lib/admin/map";
import { AdminMap } from "@/components/admin/admin-map";
import { MapLegendList } from "@/components/admin/map-legend-list";

export default async function AdminMapPage() {
  await requireRole("admin");
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("admin_map_points");
  if (error) throw new Error(error.message);
  const points = mapPoints(data as RawMapPoints);
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-ink">الخريطة</h1>
      <AdminMap points={points} />
      <MapLegendList points={points} />
    </div>
  );
}
