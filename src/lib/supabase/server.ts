import "server-only";
import { cookies } from "next/headers";
import { io } from "next/cache";
import { createServerClient } from "@supabase/ssr";
import { env } from "@/lib/env";

/** Supabase client bound to the current request's auth cookies (RLS applies as the signed-in user). */
export async function createServerSupabase() {
  const cookieStore = await cookies();
  // supabase-js reads the clock while loading the session; mark this as request-time work for Cache Components.
  await io();
  const e = env();
  return createServerClient(e.NEXT_PUBLIC_SUPABASE_URL, e.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) cookieStore.set(name, value, options);
        } catch {
          // Called from a Server Component: cookies are read-only there; middleware refreshes the session.
        }
      },
    },
  });
}
