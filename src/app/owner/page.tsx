import { Home } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { EmptyState } from "@/components/ui/empty-state";

export default async function OwnerHome() {
  const user = await requireRole("owner");
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-ink">أهلاً {user.fullName}</h1>
      <EmptyState
        icon={Home}
        title="ابدأ بإضافة شاليهك"
        description="قريباً: أضف شاليهك وصوره وأسعاره، واحصل على رابط الحجز ورمز QR الخاص به."
      />
    </div>
  );
}
