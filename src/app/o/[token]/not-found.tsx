import { SearchX } from "lucide-react";

export default function NotFound() {
  return (
    <main className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center px-4 py-16 text-center">
      <SearchX className="size-10 text-muted" aria-hidden />
      <h1 className="mt-4 text-xl font-bold text-ink">الطلب غير موجود</h1>
      <p className="mt-2 text-sm text-muted">تأكد من رابط المتابعة الذي وصلك برسالة الطلب.</p>
    </main>
  );
}
