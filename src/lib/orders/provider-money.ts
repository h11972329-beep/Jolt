type Snapshot = { owner_pct: number; platform_pct: number } | null;
export type MoneyRow = { label: string; amount: number; strong?: boolean };

/** The provider's view of an order's money. Cash: they collect the total and owe the owner's and platform's share.
 *  Online: the guest paid Jolt; the shares are deducted and the provider's net is paid out with the weekly payouts. */
export function providerMoney(o: { price: number; delivery_fee: number; total: number; payment_method: string;
                                   commission_snapshot: Snapshot }): { rows: MoneyRow[]; completeNote: string } {
  const s = o.commission_snapshot;
  const owes = s ? Math.floor((o.price * s.owner_pct) / 10000) + Math.floor((o.price * s.platform_pct) / 10000) : null;
  const rows: MoneyRow[] = [{ label: "الخدمة", amount: o.price }, { label: "التوصيل (لك كاملاً)", amount: o.delivery_fee }];
  if (o.payment_method === "online") {
    rows.push({ label: "دفعه العميل إلكترونياً", amount: o.total, strong: owes === null });
    if (owes !== null) {
      rows.push({ label: "حصة المالك والمنصة (تُخصم)", amount: owes },
                { label: "صافي حصتك (يُحوَّل لحسابك البنكي)", amount: o.total - owes, strong: true });
    }
    return { rows, completeNote: "بعد التأكيد تُضاف حصتك إلى أرباحك وتُحوَّل لحسابك البنكي مع التحويلات الأسبوعية." };
  }
  rows.push({ label: "تستلم نقداً", amount: o.total, strong: true });
  if (owes !== null) rows.push({ label: "حصة المالك والمنصة المستحقة عليك", amount: owes });
  return { rows, completeNote: "بعد التأكيد تُسجَّل العمولة وحصة المالك المستحقة عليك من المبلغ النقدي." };
}
