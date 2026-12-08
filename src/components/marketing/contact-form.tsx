"use client";
import { useActionState, useEffect } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toaster";
import { submitInquiry, type InquiryState } from "@/app/(marketing)/contact/actions";

export function ContactForm() {
  const [state, action, pending] = useActionState<InquiryState, FormData>(submitInquiry, { ok: false });
  const e = state.errors ?? {};
  const v = state.values ?? {};

  useEffect(() => {
    if (state.ok && state.submittedAt) toast.success("تم استلام رسالتك، سنتواصل معك قريباً");
  }, [state.ok, state.submittedAt]);

  return (
    <form action={action} noValidate className="space-y-5" key={state.ok ? state.submittedAt : "form"}>
      <div>
        <Label htmlFor="inq-name" required>الاسم</Label>
        <Input id="inq-name" name="name" autoComplete="name" maxLength={120} defaultValue={v.name} error={e.name} />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <Label htmlFor="inq-phone">رقم الجوال</Label>
          <Input id="inq-phone" name="phone" type="tel" inputMode="tel" dir="ltr" placeholder="05XXXXXXXX" autoComplete="tel" defaultValue={v.phone} error={e.phone} className="text-end" />
        </div>
        <div>
          <Label htmlFor="inq-email">البريد الإلكتروني</Label>
          <Input id="inq-email" name="email" type="email" dir="ltr" autoComplete="email" defaultValue={v.email} error={e.email} className="text-end" />
        </div>
      </div>
      <div>
        <Label htmlFor="inq-message" required>رسالتك</Label>
        <Textarea id="inq-message" name="message" rows={5} maxLength={4000} defaultValue={v.message} error={e.message} />
      </div>
      {/* Honeypot: hidden from people, filled by bots. */}
      <div aria-hidden className="absolute -start-[9999px] h-0 overflow-hidden">
        <label htmlFor="inq-website">الموقع</label>
        <input id="inq-website" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>
      {e.form && <FieldError>{e.form}</FieldError>}
      <Button type="submit" size="lg" loading={pending} className="w-full sm:w-auto">
        <Send aria-hidden /> إرسال
      </Button>
    </form>
  );
}
