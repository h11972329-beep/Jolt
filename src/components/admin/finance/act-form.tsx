"use client";
import { useActionState } from "react";
import { cn } from "@/lib/cn";

export type ActState = { ok: boolean; message?: string };
export type Act = (prev: ActState, fd: FormData) => Promise<ActState>;

/** One admin action on one row: hidden fields, optional inputs, submit buttons (a button's name/value is sent), and
 *  the result line. */
export function ActForm({ action, hidden, children, className }: {
  action: Act; hidden: Record<string, string>; children: React.ReactNode; className?: string;
}) {
  const [state, formAction, pending] = useActionState<ActState, FormData>(action, { ok: false });
  return (
    <form action={formAction} className={cn("flex flex-wrap items-end gap-2", className)} aria-busy={pending}>
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <fieldset disabled={pending} className="contents">{children}</fieldset>
      {state.message && <p role={state.ok ? "status" : "alert"} className={cn("w-full text-xs", state.ok ? "text-success" : "text-danger")}>{state.message}</p>}
    </form>
  );
}

export const smallInput = "h-9 rounded-control border border-line bg-white px-3 text-sm";
