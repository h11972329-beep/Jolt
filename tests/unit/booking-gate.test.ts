import { FLAG_DEFAULTS } from "@/lib/flags";
import { bookingMode, previewReason } from "@/lib/booking/gate";

const on = { ...FLAG_DEFAULTS, stay_bookings: true };
const off = { ...FLAG_DEFAULTS, stay_bookings: false };
const active = { status: "active", bookings_enabled: true };

test("live only when the flag, the status and the property switch all allow it", () => {
  expect(bookingMode(on, active)).toBe("live");
  expect(bookingMode(off, active)).toBe("preview");
  expect(bookingMode(on, { ...active, bookings_enabled: false })).toBe("preview");
  expect(bookingMode(on, { ...active, status: "pending_review" })).toBe("preview");
});

test("the owner sees why the page is a preview", () => {
  expect(previewReason(on, { status: "draft", bookings_enabled: false })).toBe("بانتظار اعتماد الشاليه");
  expect(previewReason(on, { status: "active", bookings_enabled: false })).toBe("الحجوزات غير مفعّلة لهذا الشاليه");
  expect(previewReason(off, active)).toBe("استقبال الحجوزات مغلق مؤقتاً على المنصة");
  expect(previewReason(on, active)).toBeNull();
});
