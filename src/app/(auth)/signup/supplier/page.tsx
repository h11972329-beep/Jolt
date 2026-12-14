import type { Metadata } from "next";
import { SignupPage } from "@/components/auth/signup-page";

export const metadata: Metadata = { title: "التسجيل كمورد", robots: { index: false } };

export default function SupplierSignupPage() {
  return <SignupPage role="supplier" />;
}
