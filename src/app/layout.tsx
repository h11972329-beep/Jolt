import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_Arabic } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";

const plex = IBM_Plex_Sans_Arabic({
  variable: "--font-plex",
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Jolt — إدارة حجوزات الشاليهات", template: "%s | Jolt" },
  description:
    "استقبل حجوزاتك إلكترونياً، واعرض خدماتك الإضافية، واحصل على مستحقاتك تلقائياً.",
  applicationName: "Jolt",
  metadataBase: new URL(process.env.APP_URL ?? "http://localhost:3000"),
  openGraph: { type: "website", locale: "ar_SA", siteName: "Jolt" },
};

export const viewport: Viewport = {
  themeColor: "#174BFF",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" className={`${plex.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        {children}
        <Toaster />
      </body>
    </html>
  );
}
