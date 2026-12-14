import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/legal-page";
import { SUPPLIER_TERMS, SUPPLIER_TERMS_VERSION } from "@/lib/supplier/terms";

export const metadata: Metadata = { title: "شروط الموردين", description: "شروط انضمام الموردين إلى أسعار شركاء Jolt." };

export default function SupplierTermsPage() {
  return <LegalPage title={`شروط الموردين (${SUPPLIER_TERMS_VERSION})`} sections={SUPPLIER_TERMS} />;
}
