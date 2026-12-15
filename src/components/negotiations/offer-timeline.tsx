import { formatSAR } from "@/lib/money";
import type { Offer, Side } from "@/lib/negotiations/negotiations";

const at = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });
const days = (a: number, b: number) => (a === b ? `${a} يوم` : `${a}–${b} أيام`);

/** Every offer in order, the caller's own marked «أنت». */
export function OfferTimeline({ offers, role }: { offers: Offer[]; role: Side | "admin" }) {
  const who = (a: Side) => (a === role ? "أنت" : a === "supplier" ? "المورد" : "مالك الشاليه");
  return (
    <ol className="space-y-3">
      {offers.map((o, i) => (
        <li key={i} className={`rounded-card border p-3 text-sm ${o.actor === role ? "border-jolt/30 bg-jolt-50/40" : "border-line bg-white"}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-semibold text-ink">{who(o.actor)}: {formatSAR(o.unitPrice)} للوحدة × {o.quantity}</p>
            {o.at && <time className="text-xs text-muted" dateTime={o.at}>{at.format(new Date(o.at))}</time>}
          </div>
          {o.actor === "supplier" && (
            <p className="mt-1 text-xs text-muted">
              {o.deliveryFee !== null && <>التوصيل {o.deliveryFee ? formatSAR(o.deliveryFee) : "مجاني"} · </>}
              {o.installationFee !== null && <>التركيب {o.installationFee ? formatSAR(o.installationFee) : "مجاني"} · </>}
              {o.leadMin !== null && o.leadMax !== null && <>التسليم خلال {days(o.leadMin, o.leadMax)} · </>}
              {o.validDays !== null && <>العرض صالح {o.validDays} {o.validDays === 1 ? "يوم" : "أيام"} بعد القبول</>}
            </p>
          )}
          {o.note && <p className="mt-1 whitespace-pre-line">{o.note}</p>}
        </li>
      ))}
    </ol>
  );
}
