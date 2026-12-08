import { SiteHeader } from "@/components/marketing/site-header";
import { SiteFooter } from "@/components/marketing/site-footer";
import { getFlags } from "@/lib/flags.server";
import { primaryCta } from "@/lib/flags";

export default async function MarketingLayout({ children }: { children: React.ReactNode }) {
  const flags = await getFlags();
  return (
    <>
      <SiteHeader cta={primaryCta(flags)} />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </>
  );
}
