import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import {
  toCity, toComplaint, toDistrict, toCounts, toPartnerRow, toPerformance, toRating, toReport, toReview,
  type City, type Complaint, type District, type OfferReport, type PartnerCounts, type PartnerListKind, type PartnerListRow, type Performance,
  type Rating, type Review,
} from "./oversight";

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T | null> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc(fn, args);
  return error ? null : (data as T);
}
const list = async <T>(fn: string, args: Record<string, unknown>, map: (r: unknown) => T): Promise<T[]> =>
  ((await rpc<unknown[]>(fn, args)) ?? []).map(map);

/** One complaint the caller is a party to (or any, for admins), with its messages; null otherwise. */
export async function loadComplaint(id: string): Promise<Complaint | null> {
  const d = await rpc<unknown>("complaint_view", { p_id: id });
  return d ? toComplaint(d) : null;
}
export const orderComplaints = (orderId: string): Promise<Complaint[]> => list("order_complaints_for", { p_order: orderId }, toComplaint);
export const myComplaints = (): Promise<Complaint[]> => list("my_complaints", {}, toComplaint);
export const adminComplaints = (status: string | null): Promise<Complaint[]> => list("admin_complaints", { p_status: status ?? "all" }, toComplaint);

/** The order's review (owner and supplier of the order, and admins), or null. */
export async function orderReview(orderId: string): Promise<(Review & { repliedAt: string | null; hiddenNote: string | null }) | null> {
  const d = await rpc<Record<string, unknown> | null>("order_review", { p_order: orderId });
  return d ? { ...toReview(d), repliedAt: (d.replied_at as string) ?? null, hiddenNote: (d.hidden_note as string) ?? null } : null;
}
export async function supplierRating(supplierId: string): Promise<Rating> {
  return toRating(await rpc<unknown>("supplier_rating", { p_supplier: supplierId }));
}
export const supplierReviews = (supplierId: string): Promise<Review[]> => list("supplier_reviews_for", { p_supplier: supplierId }, toReview);
export const adminReports = (status: string | null): Promise<OfferReport[]> => list("admin_reports", { p_status: status ?? "all" }, toReport);

export type AgreementView = { version: number; body: string; publishedAt: string; accepted: boolean } | null;
/** The current supplier agreement for the caller's supplier; null when none is published. */
export async function currentAgreement(): Promise<AgreementView> {
  const d = await rpc<Record<string, unknown> | null>("current_agreement");
  return d ? { version: Number(d.version), body: String(d.body), publishedAt: String(d.published_at), accepted: d.accepted === true } : null;
}
export type AgreementState = {
  current: { version: number; body: string; publishedAt: string } | null; accepted: number; suppliers: number;
  pending: { id: string; tradeName: string }[];
};
export async function adminAgreementState(): Promise<AgreementState> {
  const d = (await rpc<Record<string, unknown>>("admin_agreement_state")) ?? {};
  const c = d.current as Record<string, unknown> | null | undefined;
  return {
    current: c ? { version: Number(c.version), body: String(c.body), publishedAt: String(c.published_at) } : null,
    accepted: Number(d.accepted ?? 0), suppliers: Number(d.suppliers ?? 0),
    pending: ((d.pending as Record<string, unknown>[] | undefined) ?? []).map((p) => ({ id: String(p.id), tradeName: String(p.trade_name) })),
  };
}
export type CommissionState = { enabled: boolean; pct: number; overrides: { categoryId: number; pct: number }[]; recorded30d: number; orders30d: number };
export async function adminCommissionState(): Promise<CommissionState> {
  const d = (await rpc<Record<string, unknown>>("admin_commission_state")) ?? {};
  return {
    enabled: d.enabled === true, pct: Number(d.pct ?? 0), recorded30d: Number(d.recorded_30d ?? 0), orders30d: Number(d.orders_30d ?? 0),
    overrides: ((d.overrides as Record<string, unknown>[] | undefined) ?? []).map((o) => ({ categoryId: Number(o.category_id), pct: Number(o.pct) })),
  };
}
export const adminCities = (): Promise<City[]> => list("admin_cities", {}, toCity);
export const adminDistricts = (city: number): Promise<District[]> => list("admin_districts", { p_city: city }, toDistrict);
export async function adminPartnerCounts(): Promise<PartnerCounts> {
  return toCounts(await rpc<unknown>("admin_partner_counts"));
}
export type PartnerListFilter = { status?: string | null; supplier?: string | null; city?: number | null; q?: string | null };
export const adminPartnerList = (kind: PartnerListKind, f: PartnerListFilter = {}): Promise<PartnerListRow[]> =>
  list("admin_partner_list", { p_kind: kind, p_status: f.status ?? null, p_supplier: f.supplier ?? null, p_city: f.city ?? null, p_q: f.q ?? null }, toPartnerRow);
/** Performance for admins (any supplier) or the supplier's own members; null otherwise. */
export async function supplierPerformance(supplierId: string): Promise<Performance | null> {
  const d = await rpc<unknown>("supplier_performance", { p_supplier: supplierId });
  return d ? toPerformance(d) : null;
}
