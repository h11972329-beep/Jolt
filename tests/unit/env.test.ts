import { parseEnv } from "@/lib/env";

const base = {
  NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
  APP_ENV: "development",
};

test("missing optional keys parse fine", () => {
  expect(parseEnv(base).APP_ENV).toBe("development");
});
test("test key in production throws", () => {
  expect(() => parseEnv({ ...base, APP_ENV: "production", MOYASAR_SECRET_KEY: "sk_test_abc" })).toThrow("TEST_KEY_IN_PRODUCTION");
});
test("live key in development throws", () => {
  expect(() => parseEnv({ ...base, MOYASAR_SECRET_KEY: "sk_live_abc" })).toThrow("LIVE_KEY_IN_DEVELOPMENT");
});
test("bad IBAN throws", () => {
  expect(() => parseEnv({ ...base, JOLT_BANK_IBAN: "SA12" })).toThrow(/JOLT_BANK_IBAN/);
  expect(() => parseEnv({ ...base, JOLT_BANK_IBAN: "SA0380000000608010167518" })).toThrow(/JOLT_BANK_IBAN/);
});
test("valid IBAN is accepted and normalised", () => {
  expect(parseEnv({ ...base, JOLT_BANK_IBAN: "SA03 8000 0000 6080 1016 7519" }).JOLT_BANK_IBAN).toBe("SA0380000000608010167519");
});
test("bank beneficiary and name need 2 characters", () => {
  expect(() => parseEnv({ ...base, JOLT_BANK_BENEFICIARY: "A" })).toThrow(/JOLT_BANK_BENEFICIARY/);
  expect(parseEnv({ ...base, JOLT_BANK_NAME: "بنك D360" }).JOLT_BANK_NAME).toBe("بنك D360");
});
test("missing Supabase URL throws", () => {
  expect(() => parseEnv({ APP_ENV: "development" })).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
});
test("a pk_live with an sk_test is refused", () => {
  expect(() => parseEnv({ ...base, MOYASAR_SECRET_KEY: "sk_test_abc", MOYASAR_PUBLISHABLE_KEY: "pk_live_abc" })).toThrow("KEY_MODE_MISMATCH");
  expect(parseEnv({ ...base, MOYASAR_SECRET_KEY: "sk_test_abc", MOYASAR_PUBLISHABLE_KEY: "pk_test_abc" }).MOYASAR_PUBLISHABLE_KEY).toBe("pk_test_abc");
});
