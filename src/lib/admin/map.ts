export type MapProperty = {
  id: string; name: string; slug: string; status: "draft" | "pending_review" | "active" | "suspended"; bookingsEnabled: boolean;
  lat: number | null; lng: number | null; city: string;
};
export type ProviderCity = { city: string; lat: number; lng: number; count: number };
export type MapPoints = { plotted: MapProperty[]; unplotted: MapProperty[]; providerCities: ProviderCity[] };
export type MarkerTone = "bookable" | "active" | "pending" | "suspended" | "draft";

type RawProperty = { id: string; name: string; slug: string; status: string; bookings_enabled: boolean; lat: number | null; lng: number | null; city: string };
export type RawMapPoints = { properties?: RawProperty[]; provider_cities?: { city: string; lat: number | null; lng: number | null; count: number }[] } | null;

const STATUSES: readonly string[] = ["draft", "pending_review", "active", "suspended"];
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** `admin_map_points()` split into what can be drawn and what has no coordinates. */
export function mapPoints(raw: RawMapPoints): MapPoints {
  const all: MapProperty[] = (raw?.properties ?? []).map((p) => ({
    id: p.id, name: p.name, slug: p.slug, status: (STATUSES.includes(p.status) ? p.status : "draft") as MapProperty["status"], bookingsEnabled: p.bookings_enabled, lat: num(p.lat), lng: num(p.lng), city: p.city,
  }));
  return {
    plotted: all.filter((p) => p.lat !== null && p.lng !== null),
    unplotted: all.filter((p) => p.lat === null || p.lng === null),
    providerCities: (raw?.provider_cities ?? []).flatMap((c) => {
      const lat = num(c.lat), lng = num(c.lng);
      return lat !== null && lng !== null ? [{ city: c.city, lat, lng, count: c.count }] : [];
    }),
  };
}

export function markerTone(p: MapProperty): MarkerTone {
  if (p.status === "active") return p.bookingsEnabled ? "bookable" : "active";
  return p.status === "pending_review" ? "pending" : p.status;
}

export const TONE: Record<MarkerTone, { label: string; color: string }> = {
  bookable: { label: "يستقبل حجوزات", color: "#059669" }, active: { label: "نشط بلا حجز", color: "#2563eb" },
  pending: { label: "بانتظار المراجعة", color: "#d97706" }, suspended: { label: "موقوف", color: "#dc2626" }, draft: { label: "مسودة", color: "#6b7280" },
};
export const PROVIDER_COLOR = "#7c3aed";
