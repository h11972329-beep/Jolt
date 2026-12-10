import { render, screen } from "@testing-library/react";
import { mapPoints, markerTone, type MapProperty } from "@/lib/admin/map";
import { MapLegendList } from "@/components/admin/map-legend-list";

const raw = {
  properties: [
    { id: "p1", name: "شاليه النخيل", slug: "nakheel", status: "active", bookings_enabled: true, lat: 24.7, lng: 46.7, city: "الرياض" },
    { id: "p2", name: "شاليه البحر", slug: "bahr", status: "pending_review", bookings_enabled: false, lat: null, lng: null, city: "جدة" },
  ],
  provider_cities: [{ city: "الرياض", lat: 24.7, lng: 46.7, count: 3 }],
};

test("properties without coordinates are listed but not plotted", () => {
  const m = mapPoints(raw);
  expect(m.plotted.map((p) => p.id)).toEqual(["p1"]);
  expect(m.unplotted.map((p) => p.id)).toEqual(["p2"]);
  expect(m.providerCities).toEqual([{ city: "الرياض", lat: 24.7, lng: 46.7, count: 3 }]);
});

test("marker tone follows status and bookings", () => {
  const p: MapProperty = { id: "x", name: "x", slug: "x", status: "active", bookingsEnabled: true, lat: 1, lng: 1, city: "c" };
  expect(markerTone(p)).toBe("bookable");
  expect(markerTone({ ...p, bookingsEnabled: false })).toBe("active");
  expect(markerTone({ ...p, status: "pending_review" })).toBe("pending");
  expect(markerTone({ ...p, status: "suspended", bookingsEnabled: false })).toBe("suspended");
  expect(markerTone({ ...p, status: "draft" })).toBe("draft");
});

test("the legend list names every property and counts providers per city", () => {
  render(<MapLegendList points={mapPoints(raw)} />);
  expect(screen.getByText("شاليه النخيل")).toBeInTheDocument();
  expect(screen.getByText("شاليه البحر")).toBeInTheDocument();
  expect(screen.getByText("بلا موقع على الخريطة")).toBeInTheDocument();
  expect(screen.getByText("3 مورد")).toBeInTheDocument();
});
