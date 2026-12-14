import { Store } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";

/** An admin (or any account) opening /supplier without a store of its own. */
export function NotSupplier() {
  return <EmptyState icon={Store} title="هذا الحساب ليس حساب مورد" description="يدير المورد متجره من حسابه الخاص. يمكن للإدارة مراجعة الموردين من لوحة الإدارة." />;
}
