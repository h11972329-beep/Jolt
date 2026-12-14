// Shapes of the inquiry RPCs (0042). Pure.
export type InquirySide = "owner" | "supplier";
export type InquiryRow = {
  id: string; productName: string; coverUrl: string | null; counterpart: string; city: string; status: "open" | "closed";
  waiting: boolean; unread: boolean; lastAt: string;
};
export type InquiryMessage = { id: string; mine: boolean; sender: InquirySide; body: string; files: { url: string; name: string }[]; at: string };
export type InquiryThread = {
  id: string; role: InquirySide | "admin"; status: "open" | "closed"; locked: boolean; productId: string; productName: string;
  coverUrl: string | null; supplierName: string; ownerName: string; city: string; messages: InquiryMessage[];
};
export type ActionResult = { ok: boolean; message?: string };

type Raw = Record<string, unknown>;

export function toInquiryRow(raw: unknown, side: InquirySide, url: (p: string) => string): InquiryRow {
  const r = raw as Raw;
  return {
    id: String(r.id), productName: String(r.product_name ?? ""), coverUrl: r.cover_path ? url(String(r.cover_path)) : null,
    counterpart: String((side === "supplier" ? r.owner_name : r.supplier_name) ?? ""), city: String(r.city ?? ""),
    status: r.status === "closed" ? "closed" : "open", waiting: !!r.waiting, unread: !!r.unread, lastAt: String(r.last_message_at ?? ""),
  };
}

export function toThread(raw: unknown, url: (p: string) => string, signed: Record<string, string>): InquiryThread {
  const r = raw as Raw;
  const role = r.role as InquiryThread["role"];
  return {
    id: String(r.id), role, status: r.status === "closed" ? "closed" : "open", locked: !!r.locked, productId: String(r.product_id),
    productName: String(r.product_name ?? ""), coverUrl: r.cover_path ? url(String(r.cover_path)) : null,
    supplierName: String(r.supplier_name ?? ""), ownerName: String(r.owner_name ?? ""), city: String(r.city ?? ""),
    messages: ((r.messages ?? []) as Raw[]).map((m) => ({
      id: String(m.id), sender: m.sender_kind as InquirySide, mine: m.sender_kind === role, body: String(m.body ?? ""), at: String(m.created_at),
      files: ((m.attachments ?? []) as string[]).filter((p) => signed[p]).map((p, i) => ({ url: signed[p], name: `مرفق ${i + 1}` })),
    })),
  };
}
