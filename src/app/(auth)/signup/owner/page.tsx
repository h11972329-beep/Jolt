import type { Metadata } from "next";
import { SignupPage } from "@/components/auth/signup-page";

export const metadata: Metadata = { title: "إنشاء حساب مالك", robots: { index: false } };

export default function OwnerSignupPage() {
  return <SignupPage role="owner" />;
}
