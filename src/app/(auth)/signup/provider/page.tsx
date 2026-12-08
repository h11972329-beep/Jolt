import type { Metadata } from "next";
import { SignupPage } from "@/components/auth/signup-page";

export const metadata: Metadata = { title: "التسجيل كمقدم خدمة", robots: { index: false } };

export default function ProviderSignupPage() {
  return <SignupPage role="provider" />;
}
