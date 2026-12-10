import { ComplaintForm } from "@/components/support/complaint-form";
import { ComplaintsList, type ComplaintRow } from "@/components/support/complaints-list";
import type { ComplaintState } from "@/lib/support/schemas";

/** On a guest's booking or order page: their complaints, and a collapsed form to file one. */
export function GuestSupport({ rows, submit }: { rows: ComplaintRow[]; submit: (prev: ComplaintState, form: FormData) => Promise<ComplaintState> }) {
  return (
    <section aria-labelledby="support-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
      {rows.length > 0 && <>
        <h2 id="support-h" className="font-bold text-ink">شكاواك</h2>
        <ComplaintsList rows={rows} />
      </>}
      <details className="group" open={false}>
        <summary id={rows.length ? undefined : "support-h"} className="cursor-pointer text-sm font-semibold text-jolt">لديك مشكلة؟ أبلغنا</summary>
        <div className="mt-3"><ComplaintForm submit={submit} heading="شكوى لفريق Jolt" idPrefix="gc" /></div>
      </details>
    </section>
  );
}
