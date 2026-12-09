import { parseBankAccount } from "@/lib/finance/schemas";

const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const VALID = "SA0380000000608010167519";

test("parseBankAccount accepts a spaced IBAN and Arabic digits; rejects a non-SA IBAN", () => {
  const arabic = "SA٠٣ ٨٠٠٠ ٠٠٠٠ ٦٠٨٠ ١٠١٦ ٧٥١٩".toLowerCase();
  const ok = parseBankAccount(fd({ bank_name: " الراجحي ", iban: arabic, beneficiary_name: "محمد علي", national_id_last4: "" }));
  expect(ok).toEqual({ ok: true, data: { bankName: "الراجحي", iban: VALID, beneficiaryName: "محمد علي", nationalIdLast4: null } });
  const withId = parseBankAccount(fd({ bank_name: "الأهلي", iban: VALID, beneficiary_name: "محمد علي", national_id_last4: "١٢٣٤" }));
  expect(withId.ok && withId.data.nationalIdLast4).toBe("1234");
  const bad = parseBankAccount(fd({ bank_name: "بنك", iban: "AE070331234567890123456", beneficiary_name: "محمد علي", national_id_last4: "" }));
  expect(bad.ok).toBe(false);
  expect(!bad.ok && bad.errors.iban).toBeTruthy();
  const badLast4 = parseBankAccount(fd({ bank_name: "بنك", iban: VALID, beneficiary_name: "محمد علي", national_id_last4: "12" }));
  expect(!badLast4.ok && badLast4.errors.national_id_last4).toBeTruthy();
});
