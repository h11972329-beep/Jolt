import type { Flags } from "@/lib/flags";

type Gate = { status: string; bookings_enabled: boolean };

/** The public page takes requests only when the platform flag, approval and the property switch all allow it. */
export function bookingMode(flags: Flags, p: Gate): "live" | "preview" {
  return flags.stay_bookings && p.status === "active" && p.bookings_enabled ? "live" : "preview";
}

/** Why a page is a preview, for its owner; null when live. */
export function previewReason(flags: Flags, p: Gate): string | null {
  if (p.status !== "active") return "بانتظار اعتماد الشاليه";
  if (!p.bookings_enabled) return "الحجوزات غير مفعّلة لهذا الشاليه";
  if (!flags.stay_bookings) return "استقبال الحجوزات مغلق مؤقتاً على المنصة";
  return null;
}
