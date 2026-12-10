import { ComplaintForm } from "@/components/support/complaint-form";
import { ComplaintsList, type ComplaintRow } from "@/components/support/complaints-list";
import type { ComplaintState } from "@/lib/support/schemas";

const card = "rounded-card border border-line/70 bg-white p-5 shadow-soft";

/** The support page for owners and providers: write to Jolt, and follow earlier complaints. */
export function MySupport({ rows, submit }: { rows: ComplaintRow[]; submit: (prev: ComplaintState, form: FormData) => Promise<ComplaintState> }) {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-ink">الدعم</h1>
        <p className="text-sm text-muted">اكتب لنا عن أي مشكلة، ويصلك الرد هنا وفي الإشعارات.</p>
      </div>
      <section aria-labelledby="new-h" className={card}>
        <h2 id="new-h" className="mb-4 text-lg font-bold text-ink">شكوى جديدة</h2>
        <ComplaintForm submit={submit} heading="شكوى جديدة" />
      </section>
      <section aria-labelledby="mine-h" className={card}>
        <h2 id="mine-h" className="text-lg font-bold text-ink">شكاواي</h2>
        {rows.length ? <ComplaintsList rows={rows} /> : <p className="mt-2 text-sm text-muted">لا شكاوى بعد.</p>}
      </section>
    </div>
  );
}
