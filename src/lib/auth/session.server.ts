import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { loadProfile } from "@/lib/auth/profile.server";
import { decideAccess, type AppRole, type Area } from "@/lib/auth/roles";

export type CurrentUser = { id: string; email: string; fullName: string; roles: AppRole[]; status: string };

/** The verified signed-in user (Auth server check via getUser) with profile and roles; once per request. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const sb = await createServerSupabase();
  const { data, error } = await sb.auth.getUser();
  if (error || !data.user) return null;
  const profile = await loadProfile(sb, data.user.id);
  if (!profile) return null;
  return { id: data.user.id, email: data.user.email ?? "", ...profile };
});

/** Lets the current user into `area` or redirects (suspended users are signed out first). */
export async function requireRole(area: Area): Promise<CurrentUser> {
  const user = await getCurrentUser();
  const access = decideAccess(user, area);
  if ("redirect" in access) {
    // Server Components cannot clear cookies; the sign-out route can.
    redirect(
      !access.signOut ? access.redirect : access.redirect.includes("suspended") ? "/auth/signout?reason=suspended" : "/auth/signout",
    );
  }
  return user!;
}
