"use client";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import { markerTone, PROVIDER_COLOR, TONE, type MapPoints } from "@/lib/admin/map";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Chalets (coloured by state) and provider cities on an OpenStreetMap of Saudi Arabia. Leaflet loads in the browser only. */
export function AdminMap({ points }: { points: MapPoints }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let map: import("leaflet").Map | undefined;
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !el.current) return;
      map = L.map(el.current, { center: [23.9, 45.1], zoom: 5, scrollWheelZoom: false });
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap" }).addTo(map);
      for (const c of points.providerCities) {
        L.circleMarker([c.lat, c.lng], { radius: 8 + Math.min(c.count, 12), color: PROVIDER_COLOR, fillOpacity: 0.15, weight: 1 })
          .bindTooltip(`${esc(c.city)}: ${c.count} مورد`).addTo(map);
      }
      for (const p of points.plotted) {
        const t = TONE[markerTone(p)];
        L.circleMarker([p.lat!, p.lng!], { radius: 7, color: "#fff", weight: 2, fillColor: t.color, fillOpacity: 1 })
          .bindPopup(`<strong>${esc(p.name)}</strong><br>${esc(p.city)} · ${t.label}<br><a href="/c/${encodeURIComponent(p.slug)}" target="_blank">معاينة</a>`)
          .addTo(map);
      }
    });
    return () => { cancelled = true; map?.remove(); };
  }, [points]);
  return <div ref={el} role="region" aria-label="خريطة الشاليهات والموردين" className="h-[60vh] min-h-80 w-full overflow-hidden rounded-card border border-line/70" />;
}
