"use client";
import { Toaster as Sonner } from "sonner";

export function Toaster() {
  return (
    <Sonner
      dir="rtl"
      position="top-center"
      richColors
      toastOptions={{ style: { fontFamily: "var(--font-sans)", borderRadius: 12 } }}
    />
  );
}
export { toast } from "sonner";
