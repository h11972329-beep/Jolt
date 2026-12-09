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
  expect(() => parseEnv({ ...base, JOLT_IBAN: "SA12" })).toThrow(/JOLT_IBAN/);
});
test("valid IBAN is accepted", () => {
  expect(parseEnv({ ...base, JOLT_IBAN: "SA0380000000608010167519" }).JOLT_IBAN).toBe("SA0380000000608010167519");
});
test("missing Supabase URL throws", () => {
  expect(() => parseEnv({ APP_ENV: "development" })).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
});
test("a pk_live with an sk_test is refused", () => {
  expect(() => parseEnv({ ...base, MOYASAR_SECRET_KEY: "sk_test_abc", MOYASAR_PUBLISHABLE_KEY: "pk_live_abc" })).toThrow("KEY_MODE_MISMATCH");
  expect(parseEnv({ ...base, MOYASAR_SECRET_KEY: "sk_test_abc", MOYASAR_PUBLISHABLE_KEY: "pk_test_abc" }).MOYASAR_PUBLISHABLE_KEY).toBe("pk_test_abc");
});
