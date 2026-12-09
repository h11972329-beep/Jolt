import { parseGuest, parseOtp, parseSelection } from "@/lib/booking/schemas";

const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

test("night selection needs a checkout after the check-in", () => {
  expect(parseSelection(fd({ unit: "night", check_in: "2027-03-03", check_out: "2027-03-05" })))
    .toEqual({ ok: true, data: { checkIn: "2027-03-03", checkOut: "2027-03-05", periodId: null } });
  const same = parseSelection(fd({ unit: "night", check_in: "2027-03-03", check_out: "2027-03-03" }));
  expect(same).toEqual({ ok: false, errors: { check_out: "اختر تاريخ المغادرة بعد الوصول" } });
  expect(parseSelection(fd({ unit: "night", check_in: "3/3/2027", check_out: "2027-03-05" })).ok).toBe(false);
});

test("period selection needs a period id and ignores the checkout", () => {
  const id = "0f8fad5b-d9cb-469f-a165-70867728950e";
  expect(parseSelection(fd({ unit: "period", check_in: "2027-03-03", period_id: id, check_out: "2027-03-09" })))
    .toEqual({ ok: true, data: { checkIn: "2027-03-03", checkOut: null, periodId: id } });
  expect(parseSelection(fd({ unit: "period", check_in: "2027-03-03" }))).toEqual({ ok: false, errors: { period_id: "اختر فترة من القائمة" } });
});

test("guest details: Arabic digits, Saudi mobile, guest range, notes length", () => {
  const ok = parseGuest(fd({ name: "  سارة أحمد ", phone: "٠٥٠١٢٣٤٥٦٧", guests: "٤", notes: "" }), 10);
  expect(ok).toEqual({ ok: true, data: { name: "سارة أحمد", phone: "0501234567", guests: 4, notes: null } });
  const bad = parseGuest(fd({ name: "س", phone: "0123", guests: "12", notes: "x".repeat(501) }), 10);
  expect(bad).toEqual({ ok: false, errors: {
    name: "اكتب اسمك", phone: "رقم جوال سعودي يبدأ بـ 05", guests: "عدد الضيوف بين 1 و 10", notes: "الملاحظات 500 حرف كحد أقصى",
  } });
});

test("OTP is six digits; Arabic digits accepted", () => {
  expect(parseOtp("١٢٣٤٥٦")).toBe("123456");
  expect(parseOtp(" 123456 ")).toBe("123456");
  expect(parseOtp("12345")).toBeNull();
});
