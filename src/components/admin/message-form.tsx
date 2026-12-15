"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useOrderAction, type OrderAction } from "@/components/purchases/order-action";
import { AUDIENCES, type Account, type Audience } from "@/lib/admin/messages";

const ROLE: Record<string, string> = { owner: "صاحب شاليه", supplier: "مورد", provider: "مقدم خدمة", super_admin: "مشرف" };

/** Compose a message from Jolt: pick who receives it (everyone, a group, or one account), then a title and the text. */
export function MessageForm({ action, find }: { action: OrderAction; find: (q: string) => Promise<Account[]> }) {
  const form = useRef<HTMLFormElement>(null);
  const [audience, setAudience] = useState<Audience>("all");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Account[]>([]);
  const [picked, setPicked] = useState<Account | null>(null);
  const { state, run, pending } = useOrderAction(action, () => { form.current?.reset(); setPicked(null); setQ(""); setFound([]); setAudience("all"); });

  useEffect(() => {
    if (audience !== "user" || picked || q.trim().length < 2) return;
    let live = true;
    const t = setTimeout(() => { find(q).then((r) => { if (live) setFound(r); }).catch(() => {}); }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, audience, picked, find]);

  return (
    <form ref={form} action={run} className="space-y-4 rounded-card border border-line/70 bg-white p-5 shadow-soft">
      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-ink">إلى</legend>
        <div className="flex flex-wrap gap-2">
          {AUDIENCES.map((a) => (
            <label key={a.value} className="flex cursor-pointer items-center gap-2 rounded-full border border-line px-3 py-1.5 text-sm has-[:checked]:border-jolt has-[:checked]:bg-jolt-50 has-[:checked]:text-jolt">
              <input type="radio" name="audience" value={a.value} checked={audience === a.value} onChange={() => setAudience(a.value)} className="sr-only" />
              {a.label}
            </label>
          ))}
        </div>
      </fieldset>
      {audience === "user" && (
        <div className="space-y-2">
          <input type="hidden" name="user" value={picked?.id ?? ""} />
          {picked ? (
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold text-ink">{picked.name || picked.email}</span>
              <span className="text-muted">{picked.email}</span>
              <button type="button" onClick={() => setPicked(null)} className="font-semibold text-jolt">تغيير</button>
            </p>
          ) : (
            <>
              <Label htmlFor="msg-find">ابحث بالاسم أو البريد</Label>
              <Input id="msg-find" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
              {found.length > 0 && (
                <ul aria-label="نتائج البحث" className="divide-y divide-line rounded-control border border-line">
                  {found.map((a) => (
                    <li key={a.id}>
                      <button type="button" onClick={() => { setPicked(a); setFound([]); }} className="block w-full px-3 py-2 text-start text-sm hover:bg-canvas">
                        <span className="font-semibold text-ink">{a.name || a.email}</span>
                        <span className="ms-2 text-muted">{a.email} · {a.roles.map((r) => ROLE[r] ?? r).join("، ")}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}
      <div>
        <Label htmlFor="msg-title">العنوان</Label>
        <Input id="msg-title" name="title" maxLength={80} required />
      </div>
      <div>
        <Label htmlFor="msg-body">نص الرسالة</Label>
        <Textarea id="msg-body" name="body" rows={4} maxLength={1000} required />
      </div>
      <Button type="submit" loading={pending}>إرسال الرسالة</Button>
      {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
    </form>
  );
}
