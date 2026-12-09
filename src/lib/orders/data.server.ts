import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { createPublicSupabase, storagePublicBase } from "@/lib/supabase/public";
import type { OrderStatus } from "@/lib/status";
import type { OrderMessage } from "@/components/orders/message-thread";

const TOKEN = /^[0-9a-f]{48}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const serviceImage = (path: string) => `${storagePublicBase()}/service-images/${path}`;
const fail = (what: string, e: { message: string }): never => { throw new Error(`${what}: ${e.message}`); };

export type CommissionSnapshot = { rule_id: string; scope: string; provider_pct: number; owner_pct: number; platform_pct: number };

export type OrderView = {
  reference: string; status: OrderStatus; scheduled_at: string; created_at: string; respond_by: string | null; pay_by: string | null;
  accepted_at: string | null; on_the_way_at: string | null; arrived_at: string | null; completed_at: string | null;
  eta_minutes: number | null; price: number; delivery_fee: number; total: number; payment_method: "cash" | "online"; guest_name: string;
  service: { name: string; images: string[] }; property: { name: string; slug: string };
  booking_token: string | null; provider_phone: string | null; messages: OrderMessage[];
};

/** The guest's order behind a tracking token (anon RPC; expires stale orders first). Null for unknown tokens. */
export async function loadOrderByToken(token: string): Promise<OrderView | null> {
  if (!TOKEN.test(token)) return null;
  const sb = createPublicSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc("order_by_token", { p_token: token });
  if (error) fail("order_by_token", error);
  const o = data as OrderView | null;
  return o && { ...o, service: { ...o.service, images: o.service.images.map(serviceImage) } };
}

export type BookingOrder = { reference: string; tracking_token: string; service_name: string; status: OrderStatus; scheduled_at: string; total: number };

export async function loadBookingOrders(bookingToken: string): Promise<BookingOrder[]> {
  if (!TOKEN.test(bookingToken)) return [];
  const sb = createPublicSupabase();
  if (!sb) return [];
  const { data, error } = await sb.rpc("booking_orders", { p_booking_token: bookingToken });
  if (error) fail("booking_orders", error);
  return (data as BookingOrder[] | null) ?? [];
}

export type GuestService = {
  service_id: string; category_id: number; category_name: string; name: string; description: string | null; price: number;
  rental_duration_minutes: number | null; delivery_fee: number; travel_minutes: number; images: string[];
  accepts_cash: boolean; accepts_online: boolean;
};

/** What a guest may order on this chalet right now (empty when the marketplace is closed here). */
export async function loadGuestServices(propertyId: string): Promise<GuestService[]> {
  if (!UUID.test(propertyId)) return [];
  const sb = createPublicSupabase();
  if (!sb) return [];
  const { data, error } = await sb.rpc("guest_services", { p_property: propertyId });
  if (error) fail("guest_services", error);
  return ((data ?? []) as GuestService[]).map((s) => ({
    ...s, price: Number(s.price), delivery_fee: Number(s.delivery_fee), images: s.images.map(serviceImage),
  }));
}

export type ProviderTab = "new" | "active" | "done" | "closed";
export const TAB_STATUSES: Record<ProviderTab, OrderStatus[]> = {
  new: ["awaiting_provider"],
  active: ["accepted", "on_the_way", "arrived"],
  done: ["completed"],
  closed: ["rejected", "expired", "cancelled", "refunded"],
};

export type ProviderOrderRow = {
  id: string; reference: string; status: OrderStatus; scheduled_at: string; respond_by: string | null; total: number;
  service_name: string; property_name: string;
};

const ROW = "id, reference, status, scheduled_at, respond_by, total, services(name), properties(name)";
type RawRow = { id: string; reference: string; status: OrderStatus; scheduled_at: string; respond_by: string | null; total: number;
  services: { name: string } | null; properties: { name: string } | null };
const toRow = (r: RawRow): ProviderOrderRow => ({
  id: r.id, reference: r.reference, status: r.status, scheduled_at: r.scheduled_at, respond_by: r.respond_by, total: Number(r.total),
  service_name: r.services?.name ?? "", property_name: r.properties?.name ?? "",
});

/** The signed-in provider's orders in one tab (RLS: their own only). New ones are oldest-deadline first. */
export async function loadProviderOrders(tab: ProviderTab): Promise<ProviderOrderRow[]> {
  const sb = await createServerSupabase();
  await sb.rpc("expire_my_orders");
  const { data, error } = await sb.from("service_orders").select(ROW).in("status", TAB_STATUSES[tab])
    .order(tab === "new" ? "respond_by" : "scheduled_at", { ascending: tab === "new" || tab === "active" }).limit(100);
  if (error) fail("provider orders", error);
  return ((data ?? []) as unknown as RawRow[]).map(toRow);
}

export type ProviderOrder = ProviderOrderRow & {
  guest_name: string; guest_phone: string; price: number; delivery_fee: number; eta_minutes: number | null; payment_method: string;
  accepted_at: string | null; on_the_way_at: string | null; arrived_at: string | null; completed_at: string | null;
  commission_snapshot: CommissionSnapshot | null;
  property: { name: string; address: string | null; lat: number | null; lng: number | null } | null;
  messages: OrderMessage[];
};

export async function loadProviderOrder(id: string): Promise<ProviderOrder | null> {
  if (!UUID.test(id)) return null;
  const sb = await createServerSupabase();
  await sb.rpc("expire_my_orders");
  const { data, error } = await sb.from("service_orders")
    .select("id, reference, status, scheduled_at, respond_by, total, price, delivery_fee, eta_minutes, payment_method, guest_name, guest_phone, accepted_at, on_the_way_at, arrived_at, completed_at, commission_snapshot, services(name), properties(name, address, lat, lng)")
    .eq("id", id).maybeSingle();
  if (error) fail("provider order", error);
  if (!data) return null;
  const { data: msgs, error: mErr } = await sb.from("order_messages").select("sender, body, created_at").eq("order_id", id).order("created_at");
  if (mErr) fail("order messages", mErr);
  const r = data as unknown as RawRow & Omit<ProviderOrder, keyof ProviderOrderRow | "property" | "messages"> & {
    properties: { name: string; address: string | null; lat: number | null; lng: number | null } | null };
  return {
    ...toRow(r), guest_name: r.guest_name, guest_phone: r.guest_phone, price: Number(r.price), delivery_fee: Number(r.delivery_fee),
    eta_minutes: r.eta_minutes, payment_method: r.payment_method, accepted_at: r.accepted_at, on_the_way_at: r.on_the_way_at, arrived_at: r.arrived_at,
    completed_at: r.completed_at, commission_snapshot: r.commission_snapshot, property: r.properties,
    messages: (msgs ?? []) as OrderMessage[],
  };
}

export type OwnerServiceOrder = {
  id: string; reference: string; service_name: string; guest_name: string; scheduled_at: string; status: OrderStatus;
  price: number; total: number; owner_amount: number | null; commission_snapshot: CommissionSnapshot | null;
};

/** Orders on one of the owner's chalets (owner_service_orders: no provider identity). */
export async function loadOwnerServiceOrders(propertyId: string): Promise<OwnerServiceOrder[]> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.from("owner_service_orders")
    .select("id, reference, service_name, guest_name, scheduled_at, status, price, total, owner_amount, commission_snapshot")
    .eq("property_id", propertyId).order("scheduled_at", { ascending: false }).limit(50);
  if (error) fail("owner service orders", error);
  return ((data ?? []) as OwnerServiceOrder[]).map((o) => ({
    ...o, price: Number(o.price), total: Number(o.total), owner_amount: o.owner_amount === null ? null : Number(o.owner_amount),
  }));
}
