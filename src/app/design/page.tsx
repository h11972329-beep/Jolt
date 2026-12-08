import type { Metadata } from "next";
import { CalendarCheck, Coins, Sparkles, Wallet } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatCard } from "@/components/ui/stat-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { Stepper } from "@/components/ui/stepper";
import { Textarea } from "@/components/ui/textarea";
import { BOOKING_STATUS, ORDER_STATUS, PAYMENT_STATUS } from "@/lib/status";
import { formatSAR } from "@/lib/money";
import { InteractiveDemos } from "./interactive";

export const metadata: Metadata = { title: "النظام التصميمي", robots: { index: false } };

const SWATCHES = [
  { name: "Jolt Blue", hex: "#174BFF", use: "الهوية والأزرار الرئيسية" },
  { name: "Navy", hex: "#0B1E5B", use: "القوائم الجانبية والخلفيات الداكنة" },
  { name: "Success", hex: "#16A36A", use: "التأكيد والنجاح" },
  { name: "Gold", hex: "#C9A24B", use: "التفاصيل الفاخرة" },
  { name: "Background", hex: "#F7F6F1", use: "خلفية الصفحات" },
  { name: "White", hex: "#FFFFFF", use: "البطاقات والجداول" },
  { name: "Text", hex: "#20212A", use: "العناوين والنصوص" },
  { name: "Danger", hex: "#DC4545", use: "مرفوض، ملغي، فشل الدفع" },
  { name: "Warning", hex: "#E08A00", use: "بانتظار الموافقة" },
  { name: "Muted", hex: "#6B6E7B", use: "النص الثانوي" },
];

const STEPS = [
  { key: "info", label: "بيانات الشاليه" },
  { key: "amenities", label: "المرافق" },
  { key: "photos", label: "الصور" },
  { key: "pricing", label: "الأسعار" },
  { key: "policies", label: "السياسات" },
  { key: "plan", label: "الخطة" },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-bold text-ink">{title}</h2>
      {children}
    </section>
  );
}

export default function DesignPage() {
  return (
    <main className="mx-auto w-full max-w-6xl space-y-14 px-4 py-10 md:px-8">
      <header className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">النظام التصميمي</h1>
          <p className="mt-1 text-muted">مكونات وألوان وخطوط منصة Jolt</p>
        </div>
        <Logo className="h-10 w-auto" />
      </header>

      <Section title="الشعار">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="grid h-36 place-items-center rounded-card border border-line bg-white p-6"><Logo className="h-12 w-auto" /></div>
          <div className="grid h-36 place-items-center rounded-card bg-navy p-6"><Logo variant="white" className="h-12 w-auto" /></div>
          <div className="grid h-36 place-items-center rounded-card border border-line bg-white p-6"><Logo variant="mark" className="h-16 w-auto" /></div>
        </div>
      </Section>

      <Section title="الألوان">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {SWATCHES.map((s) => (
            <div key={s.hex} data-swatch className="overflow-hidden rounded-card border border-line bg-white">
              <div className="h-20" style={{ background: s.hex }} />
              <div className="p-3">
                <p className="text-sm font-semibold">{s.name}</p>
                <p className="font-mono text-xs text-muted" dir="ltr">{s.hex}</p>
                <p className="mt-1 text-xs text-muted">{s.use}</p>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="الخط — IBM Plex Sans Arabic">
        <Card>
          <CardContent className="space-y-3">
            <p className="text-4xl font-bold">إدارة شاليهك أصبحت أسهل</p>
            <p className="text-2xl font-semibold">زد دخلك واربط مع خدماتنا</p>
            <p className="text-lg font-medium">استقبل حجوزاتك إلكترونياً</p>
            <p className="text-base">واعرض خدماتك الإضافية، واحصل على مستحقاتك تلقائياً.</p>
            <p className="text-sm text-muted">نص ثانوي — {formatSAR(1234550)}</p>
          </CardContent>
        </Card>
      </Section>

      <Section title="الأزرار">
        <div className="flex flex-wrap items-center gap-3">
          <Button>ابدأ اشتراكك</Button>
          <Button variant="success">تأكيد الحجز</Button>
          <Button variant="gold">بريميوم</Button>
          <Button variant="outline">اكتشف كيف تعمل المنصة</Button>
          <Button variant="ghost">إلغاء</Button>
          <Button variant="danger">رفض</Button>
          <Button loading>جارٍ الحفظ</Button>
          <Button size="sm">صغير</Button>
          <Button size="lg">كبير</Button>
        </div>
      </Section>

      <Section title="النماذج">
        <Card>
          <CardContent className="grid gap-5 md:grid-cols-2">
            <div>
              <Label htmlFor="d-name" required>اسم الشاليه</Label>
              <Input id="d-name" placeholder="مثال: شاليه الواحة" />
            </div>
            <div>
              <Label htmlFor="d-phone" required>رقم الجوال</Label>
              <Input id="d-phone" dir="ltr" inputMode="tel" placeholder="05XXXXXXXX" error="رقم الجوال غير صحيح" />
            </div>
            <div className="md:col-span-2">
              <Label htmlFor="d-desc">وصف الشاليه</Label>
              <Textarea id="d-desc" placeholder="اكتب وصفاً جذاباً للعملاء…" />
            </div>
          </CardContent>
        </Card>
      </Section>

      <Section title="بطاقات الإحصائيات">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="إجمالي الحجوزات" value="128" icon={CalendarCheck} trend={{ value: "+12٪ هذا الشهر", direction: "up" }} />
          <StatCard label="الإيرادات" value={formatSAR(4850000)} icon={Wallet} />
          <StatCard label="عمولات الخدمات" value={formatSAR(320000)} icon={Coins} trend={{ value: "-3٪", direction: "down" }} />
          <StatCard label="المستحقات" value="" icon={Sparkles} loading />
        </div>
      </Section>

      <Section title="الحالات">
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">{Object.keys(BOOKING_STATUS).map((s) => <StatusBadge key={s} kind="booking" status={s} />)}</div>
          <div className="flex flex-wrap gap-2">{Object.keys(ORDER_STATUS).map((s) => <StatusBadge key={s} kind="order" status={s} />)}</div>
          <div className="flex flex-wrap gap-2">{Object.keys(PAYMENT_STATUS).map((s) => <StatusBadge key={s} kind="payment" status={s} />)}</div>
          <div className="flex flex-wrap gap-2"><Badge tone="gold">بريميوم</Badge><Badge tone="blue">جديد</Badge></div>
        </div>
      </Section>

      <Section title="مؤشر الخطوات">
        <Card><CardContent><Stepper steps={STEPS} current={3} completed={["info", "amenities", "photos"]} /></CardContent></Card>
      </Section>

      <Section title="البطاقات والحالات الفارغة">
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>شاليه الواحة</CardTitle>
              <CardDescription>الرياض — حي الرمال</CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted">٤ غرف · مسبح · جلسة خارجية</CardContent>
            <CardFooter><Button size="sm">إدارة</Button><Button size="sm" variant="ghost">معاينة</Button></CardFooter>
          </Card>
          <EmptyState title="لا توجد حجوزات بعد" description="شارك رابط شاليهك في واتساب لتبدأ باستقبال الحجوزات." action={<Button size="sm">نسخ الرابط</Button>} />
        </div>
      </Section>

      <InteractiveDemos />
    </main>
  );
}
