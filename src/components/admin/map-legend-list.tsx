import Link from "next/link";
import { markerTone, PROVIDER_COLOR, TONE, type MapPoints, type MapProperty } from "@/lib/admin/map";

const Dot = ({ color }: { color: string }) => <span aria-hidden className="inline-block size-3 shrink-0 rounded-full" style={{ background: color }} />;

function Item({ p }: { p: MapProperty }) {
  const t = TONE[markerTone(p)];
  return (
    <li className="flex items-center gap-2 py-2 text-sm">
      <Dot color={t.color} />
      <Link href={`/c/${p.slug}`} target="_blank" className="font-semibold text-ink hover:underline">{p.name}</Link>
      <span className="text-xs text-muted">{p.city} · {t.label}</span>
    </li>
  );
}

/** The map's content as a list: tone legend, every property (with or without coordinates), and providers per city. */
export function MapLegendList({ points }: { points: MapPoints }) {
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <section aria-label="دليل الألوان" className="space-y-2 md:col-span-2">
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink">
          {Object.values(TONE).map((t) => <li key={t.label} className="flex items-center gap-1.5"><Dot color={t.color} />{t.label}</li>)}
          <li className="flex items-center gap-1.5"><Dot color={PROVIDER_COLOR} />موردون</li>
        </ul>
      </section>
      <section aria-labelledby="ml-props">
        <h2 id="ml-props" className="font-bold text-ink">الشاليهات ({points.plotted.length + points.unplotted.length})</h2>
        <ul className="divide-y divide-line/70">{points.plotted.map((p) => <Item key={p.id} p={p} />)}</ul>
        {points.unplotted.length > 0 && <>
          <h3 className="mt-3 text-sm font-semibold text-muted">بلا موقع على الخريطة</h3>
          <ul className="divide-y divide-line/70">{points.unplotted.map((p) => <Item key={p.id} p={p} />)}</ul>
        </>}
      </section>
      <section aria-labelledby="ml-prov">
        <h2 id="ml-prov" className="font-bold text-ink">الموردون حسب المدينة</h2>
        {points.providerCities.length ? (
          <ul className="divide-y divide-line/70">
            {points.providerCities.map((c) => (
              <li key={c.city} className="flex items-center justify-between py-2 text-sm"><span className="text-ink">{c.city}</span><span className="text-muted">{c.count} مورد</span></li>
            ))}
          </ul>
        ) : <p className="py-2 text-sm text-muted">لا موردين معتمدين بعد.</p>}
      </section>
    </div>
  );
}
