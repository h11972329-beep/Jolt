import { GuestFrame } from "@/components/booking/guest-frame";

export default function GuestLayout({ children }: { children: React.ReactNode }) {
  return <GuestFrame>{children}</GuestFrame>;
}
