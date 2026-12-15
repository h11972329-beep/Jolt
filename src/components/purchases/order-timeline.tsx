import { STATUS_LABEL, type OrderEvent } from "@/lib/purchases/orders";

const time = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });
const ACTOR = { owner: "المالك", supplier: "المورد", system: "Jolt" } as const;

/** Every step of the order, oldest first. */
export function OrderTimeline({ events }: { events: OrderEvent[] }) {
  return (
    <ol aria-label="سجل الطلب" className="space-y-3 border-s-2 border-line ps-4">
      {events.map((e, i) => (
        <li key={`${e.at}-${i}`} className="relative text-sm">
          <span className="absolute -start-[1.3rem] top-1.5 size-2.5 rounded-full bg-jolt" aria-hidden />
          <p className="font-semibold text-ink">{STATUS_LABEL[e.status]}</p>
          <p className="text-xs text-muted"><time dateTime={e.at}>{time.format(new Date(e.at))}</time> · {ACTOR[e.actor]}</p>
          {e.note && <p className="mt-0.5 text-xs leading-6 text-ink">{e.note}</p>}
        </li>
      ))}
    </ol>
  );
}
