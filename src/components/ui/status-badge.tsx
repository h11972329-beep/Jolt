import { BOOKING_STATUS, ORDER_STATUS, PAYMENT_STATUS, PROPERTY_STATUS, SERVICE_STATUS } from "@/lib/status";
import { Badge } from "./badge";

const maps = { booking: BOOKING_STATUS, order: ORDER_STATUS, payment: PAYMENT_STATUS, property: PROPERTY_STATUS, service: SERVICE_STATUS } as const;

export function StatusBadge({ kind, status }: { kind: keyof typeof maps; status: string }) {
  const entry = (maps[kind] as Record<string, { label: string; tone: Parameters<typeof Badge>[0]["tone"] }>)[status];
  return <Badge tone={entry?.tone ?? "gray"}>{entry?.label ?? status}</Badge>;
}
