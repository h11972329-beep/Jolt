import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { COMPLAINT_KIND_LABEL, COMPLAINT_STATUS_LABEL, COMPLAINT_STATUS_TONE, type Complaint } from "@/lib/oversight/oversight";

/** The complaints on one order, each linking to its thread under `base`. */
export function OrderComplaints({ complaints, base }: { complaints: Complaint[]; base: string }) {
  if (complaints.length === 0) return null;
  return (
    <ul className="space-y-2">
      {complaints.map((k) => (
        <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line px-3 py-2 text-sm">
          <Link href={`${base}/${k.id}`} className="font-semibold text-jolt">شكوى {k.reference} · {COMPLAINT_KIND_LABEL[k.kind]}</Link>
          <Badge tone={COMPLAINT_STATUS_TONE[k.status]}>{COMPLAINT_STATUS_LABEL[k.status]}</Badge>
        </li>
      ))}
    </ul>
  );
}
