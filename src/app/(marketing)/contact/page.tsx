import type { Metadata } from "next";
import { ContactSection } from "@/components/marketing/contact-section";

export const metadata: Metadata = {
  title: "تواصل معنا",
  description: "سجّل اهتمامك بمنصة Jolt أو أرسل استفسارك، وسيتواصل معك فريقنا قريباً.",
};

export default function ContactPage() {
  return <ContactSection asPage />;
}
