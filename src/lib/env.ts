import { z } from "zod";
import { ibanValid, normalizeIban } from "@/lib/iban";

const schema = z
  .object({
    NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
    APP_ENV: z.enum(["development", "production"]).default("development"),
    APP_URL: z.string().url().optional(),
    ANTHROPIC_API_KEY: z.string().min(1).optional(),
    // Jolt's own account for bank-transfer bookings (not secrets: shown to every paying guest).
    JOLT_BANK_IBAN: z
      .string()
      .transform(normalizeIban)
      .refine(ibanValid, "JOLT_BANK_IBAN must be a valid Saudi IBAN")
      .optional(),
    JOLT_BANK_BENEFICIARY: z.string().trim().min(2).optional(),
    JOLT_BANK_NAME: z.string().trim().min(2).optional(),
    MOYASAR_SECRET_KEY: z.string().min(1).optional(),
    MOYASAR_PUBLISHABLE_KEY: z.string().min(1).optional(),
    CRON_SECRET: z.string().min(16).optional(),
    SMS_PROVIDER: z.enum(["unifonic", "msegat", "taqnyat"]).optional(),
    SMS_API_KEY: z.string().min(1).optional(),
    RESEND_API_KEY: z.string().min(1).optional(),
    // e.g. "Jolt <no-reply@your-domain.com>" on a domain verified with the email provider.
    EMAIL_FROM: z.string().trim().min(3).optional(),
    // Without a domain: send from a Gmail account with an app password (Google account → Security → App passwords).
    GMAIL_USER: z.string().trim().email().optional(),
    GMAIL_APP_PASSWORD: z.string().transform((v) => v.replace(/\s/g, "")).pipe(z.string().min(1)).optional(),
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: z.string().min(1).optional(),
    VAPID_PRIVATE_KEY: z.string().min(1).optional(),
    VAPID_SUBJECT: z.string().regex(/^(mailto:|https:\/\/)/).optional(),
    WHATSAPP_TOKEN: z.string().min(1).optional(),
    WHATSAPP_PHONE_ID: z.string().min(1).optional(),
  })
  .superRefine((env, ctx) => {
    const key = env.MOYASAR_SECRET_KEY ?? "";
    if (env.APP_ENV === "production" && key.startsWith("sk_test_")) {
      ctx.addIssue({ code: "custom", message: "TEST_KEY_IN_PRODUCTION", path: ["MOYASAR_SECRET_KEY"] });
    }
    if (env.APP_ENV === "development" && key.startsWith("sk_live_")) {
      ctx.addIssue({ code: "custom", message: "LIVE_KEY_IN_DEVELOPMENT", path: ["MOYASAR_SECRET_KEY"] });
    }
    const pk = env.MOYASAR_PUBLISHABLE_KEY ?? "";
    const mode = (k: string) => (/^(sk|pk)_test_/.test(k) ? "test" : /^(sk|pk)_live_/.test(k) ? "live" : null);
    if (key && pk && mode(key) !== mode(pk)) {
      ctx.addIssue({ code: "custom", message: "KEY_MODE_MISMATCH", path: ["MOYASAR_PUBLISHABLE_KEY"] });
    }
  });

export type Env = z.infer<typeof schema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v !== ""));
  const result = schema.safeParse(cleaned);
  if (!result.success) {
    const msg = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment — ${msg}`);
  }
  return result.data;
}

let cached: Env | undefined;
/** Validated environment, parsed once per process. */
export function env(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
