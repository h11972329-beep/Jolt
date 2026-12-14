import { ActionDialog, type AdminAction } from "@/components/admin/action-dialog";
import type { SupplierStatus } from "@/lib/supplier/steps";

const NOTE = { label: "الملاحظة للمورد", required: true, min: 3, max: 500 };

/** The decisions open to the admin for a supplier in this status. */
export function SupplierActions({ id, name, status, review }: { id: string; name: string; status: SupplierStatus; review: AdminAction }) {
  return (
    <div className="flex flex-wrap gap-2">
      {status === "pending_review" && (
        <>
          <ActionDialog label="اعتماد" title={`اعتماد «${name}»؟`} description="يستطيع المورد بعدها نشر منتجاته. تُقفل بيانات الهوية (الاسم والسجل والرقم الضريبي)."
            fields={{ id, decision: "approve" }} action={review} confirm="اعتماد المورد" />
          <ActionDialog label="إعادة للتعديل" title={`إعادة «${name}» للتعديل؟`} description="يصل المورد إشعار بملاحظتك ويعدّل ثم يرسل من جديد."
            fields={{ id, decision: "return" }} action={review} note={NOTE} confirm="إعادة للمورد" variant="outline" />
        </>
      )}
      {status === "approved" && (
        <ActionDialog label="إيقاف" title={`إيقاف «${name}»؟`} description="تختفي منتجاته ولا يستطيع النشر حتى تعيد تفعيله."
          fields={{ id, decision: "suspend" }} action={review} note={NOTE} confirm="إيقاف المورد" variant="danger" />
      )}
      {status === "suspended" && (
        <ActionDialog label="إعادة التفعيل" title={`إعادة تفعيل «${name}»؟`} fields={{ id, decision: "reinstate" }} action={review} confirm="إعادة التفعيل" />
      )}
    </div>
  );
}
