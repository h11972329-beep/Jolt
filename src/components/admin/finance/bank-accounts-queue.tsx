import { Button } from "@/components/ui/button";
import { ActForm, type Act } from "./act-form";

export type AdminBankAccount = {
  id: string; holder: string; holderType: "owner" | "provider"; bankName: string; iban: string; beneficiaryName: string;
  nationalIdLast4: string | null; docUrl: string | null;
};

/** Bank accounts waiting for review: compare the name and IBAN with the proof document, then verify or reject. */
export function BankAccountsQueue({ rows, decide }: { rows: AdminBankAccount[]; decide: Act }) {
  if (!rows.length) return <p className="text-sm text-muted">لا حسابات بانتظار التوثيق</p>;
  return (
    <ul className="divide-y divide-line/70">
      {rows.map((r) => (
        <li key={r.id} className="space-y-1.5 py-3 text-sm">
          <p className="font-semibold text-ink">{r.holder} <span className="text-xs text-muted">({r.holderType === "owner" ? "مالك" : "مزود"})</span></p>
          <p dir="ltr" className="text-end font-mono text-xs">{r.iban}</p>
          <p>المستفيد: {r.beneficiaryName} · {r.bankName}{r.nationalIdLast4 && <> · الهوية تنتهي بـ <span dir="ltr">{r.nationalIdLast4}</span></>}</p>
          {r.docUrl ? (
            <a href={r.docUrl} target="_blank" rel="noreferrer" className="text-jolt hover:underline">عرض المستند</a>
          ) : (
            <p className="text-xs text-muted">لم يُرفق مستند</p>
          )}
          <ActForm action={decide} hidden={{ id: r.id }}>
            <Button size="sm" variant="success" name="decision" value="verified">توثيق</Button>
            <Button size="sm" variant="danger" name="decision" value="rejected">رفض</Button>
          </ActForm>
        </li>
      ))}
    </ul>
  );
}
