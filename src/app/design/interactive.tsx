"use client";
import { useRef, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ErrorState } from "@/components/ui/error-state";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toaster";
import { createAlertLoop, type AlertLoop } from "@/lib/sound/alert";

export function InteractiveDemos() {
  const loop = useRef<AlertLoop | null>(null);
  const [playing, setPlaying] = useState(false);

  const toggleSound = async () => {
    loop.current ??= createAlertLoop();
    if (playing) {
      loop.current.stop();
      setPlaying(false);
      return;
    }
    try {
      await loop.current.start();
      setPlaying(true);
    } catch {
      toast.error("المتصفح منع تشغيل الصوت");
    }
  };

  return (
    <section className="space-y-4">
      <h2 className="text-xl font-bold text-ink">عناصر تفاعلية</h2>
      <div className="flex flex-wrap gap-3">
        <Dialog>
          <DialogTrigger asChild><Button variant="outline">نافذة حوار</Button></DialogTrigger>
          <DialogContent>
            <DialogTitle>تأكيد الحجز</DialogTitle>
            <DialogDescription>هل تريد تأكيد هذا الحجز؟ سيتم إشعار العميل.</DialogDescription>
            <div className="mt-6 flex gap-3"><Button variant="success">تأكيد</Button><Button variant="ghost">تراجع</Button></div>
          </DialogContent>
        </Dialog>
        <Sheet>
          <SheetTrigger asChild><Button variant="outline">لوحة جانبية</Button></SheetTrigger>
          <SheetContent>
            <SheetTitle>تفاصيل الطلب</SheetTitle>
            <SheetDescription>آلة الآيسكريم — اليوم ٧:٠٠ م</SheetDescription>
          </SheetContent>
        </Sheet>
        <Button variant="success" onClick={() => toast.success("تم تأكيد الحجز بنجاح")}>إشعار نجاح</Button>
        <Button variant={playing ? "danger" : "primary"} onClick={toggleSound}>
          {playing ? <BellOff aria-hidden /> : <Bell aria-hidden />}
          {playing ? "إيقاف الصوت" : "تشغيل صوت التنبيه"}
        </Button>
      </div>
      <Tabs defaultValue="table">
        <TabsList>
          <TabsTrigger value="table">جدول</TabsTrigger>
          <TabsTrigger value="month">شهري</TabsTrigger>
          <TabsTrigger value="week">أسبوعي</TabsTrigger>
        </TabsList>
        <TabsContent value="table" className="text-sm text-muted">عرض الحجوزات كجدول</TabsContent>
        <TabsContent value="month" className="text-sm text-muted">تقويم شهري</TabsContent>
        <TabsContent value="week" className="text-sm text-muted">تقويم أسبوعي</TabsContent>
      </Tabs>
      <ErrorState onRetry={() => toast("جارٍ إعادة المحاولة…")} />
    </section>
  );
}
