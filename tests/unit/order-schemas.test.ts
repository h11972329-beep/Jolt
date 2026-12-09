import { parseMessage, parseOrderRequest } from "@/lib/orders/schemas";

const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const SVC = "0f8fad5b-d9cb-469f-a165-70867728950e";
const NOW = Date.parse("2027-03-03T09:00:00+03:00");

test("date and time are read as Riyadh time; «الآن» means now; Arabic digits are accepted", () => {
  expect(parseOrderRequest(fd({ service_id: SVC, date: "2027-03-03", time: "١٤:٣٠", method: "cash", notes: " قرب المسبح " }), NOW))
    .toEqual({ ok: true, data: { serviceId: SVC, at: new Date("2027-03-03T14:30:00+03:00").toISOString(), method: "cash", notes: "قرب المسبح" } });
  const now = parseOrderRequest(fd({ service_id: SVC, date: "2027-03-03", time: "now", method: "cash", notes: "" }), NOW);
  expect(now).toEqual({ ok: true, data: { serviceId: SVC, at: new Date(NOW).toISOString(), method: "cash", notes: null } });
});

test("refuses a bad service, date, past time, method and long notes", () => {
  const base = { service_id: SVC, date: "2027-03-03", time: "10:00", method: "cash", notes: "" };
  expect(parseOrderRequest(fd({ ...base, service_id: "x" }), NOW)).toMatchObject({ ok: false, errors: { service_id: "اختر خدمة" } });
  expect(parseOrderRequest(fd({ ...base, date: "3/3/2027" }), NOW)).toMatchObject({ ok: false, errors: { date: "اختر التاريخ" } });
  expect(parseOrderRequest(fd({ ...base, time: "08:00" }), NOW)).toMatchObject({ ok: false, errors: { time: "اختر وقتاً من الآن فصاعداً" } });
  expect(parseOrderRequest(fd({ ...base, time: "25:00" }), NOW)).toMatchObject({ ok: false, errors: { time: "اختر الوقت" } });
  expect(parseOrderRequest(fd({ ...base, method: "card" }), NOW)).toMatchObject({ ok: false, errors: { method: "اختر طريقة الدفع" } });
  expect(parseOrderRequest(fd({ ...base, notes: "x".repeat(301) }), NOW)).toMatchObject({ ok: false, errors: { notes: "الملاحظات 300 حرف كحد أقصى" } });
});

test("a message is 1 to 1000 characters after trimming", () => {
  expect(parseMessage("  مرحبا ")).toEqual({ ok: true, body: "مرحبا" });
  expect(parseMessage("   ")).toEqual({ ok: false, error: "اكتب رسالتك" });
  expect(parseMessage("x".repeat(1001))).toEqual({ ok: false, error: "الرسالة 1000 حرف كحد أقصى" });
});

test("the QR guest gives a name and a Saudi mobile", async () => {
  const { parseContact } = await import("@/lib/orders/schemas");
  expect(parseContact(fd({ name: " سارة ", phone: "٠٥٥١٢٣٤٥٦٧" }))).toEqual({ ok: true, data: { name: "سارة", phone: "0551234567" } });
  expect(parseContact(fd({ name: "س", phone: "123" }))).toMatchObject({ ok: false, errors: { name: "اكتب اسمك", phone: "رقم جوال سعودي يبدأ بـ 05" } });
});
