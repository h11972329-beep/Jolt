"use client";
import { useEffect } from "react";
import { toast } from "@/components/ui/toaster";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { FieldError, Input, fieldClass, type InputProps } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/cn";
import type { StepState } from "@/app/owner/onboarding/actions";

type Values = StepState["values"];

/** A value to show: what was just submitted (after an error), else the saved one. */
export function pick(values: Values, name: string, saved: string | number | null | undefined): string {
  const v = values?.[name];
  if (v !== undefined) return Array.isArray(v) ? (v[0] ?? "") : v;
  return saved === null || saved === undefined ? "" : String(saved);
}
export function pickList(values: Values, name: string, saved: (string | number)[]): string[] {
  const v = values?.[name];
  if (v !== undefined) return Array.isArray(v) ? v : v === "" ? [] : [v];
  return saved.map(String);
}

export function TextField({
  label, name, error, required, hint, id: idProp, ...props
}: { label: string; name: string; error?: string; hint?: string } & InputProps) {
  const id = idProp ?? `f-${name}`;
  return (
    <div>
      <Label htmlFor={id} required={required}>{label}</Label>
      <Input id={id} name={name} error={error} {...props} />
      {hint && !error && <p className="mt-1.5 text-xs text-muted">{hint}</p>}
    </div>
  );
}

export function SelectField({
  label, name, error, required, children, defaultValue, onChange,
}: { label: string; name: string; error?: string; required?: boolean; children: React.ReactNode; defaultValue?: string; onChange?: (value: string) => void }) {
  const id = `f-${name}`;
  return (
    <div>
      <Label htmlFor={id} required={required}>{label}</Label>
      {/* Keyed by its value: React's form reset after an action would otherwise drop a select back to its first default. */}
      <select
        key={defaultValue} id={id} name={name} defaultValue={defaultValue} onChange={onChange ? (ev) => onChange(ev.target.value) : undefined}
        aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined}
        className={cn(fieldClass, "h-11 appearance-none")}
      >
        {children}
      </select>
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}

/** A group of radio or checkbox cards. */
export function ChoiceGroup({
  legend, name, type, options, selected, error, columns = 2,
}: {
  legend: string; name: string; type: "radio" | "checkbox";
  options: { value: string; label: string; description?: string }[];
  selected: string[]; error?: string; columns?: 2 | 3 | 4;
}) {
  const grid = { 2: "sm:grid-cols-2", 3: "grid-cols-2 sm:grid-cols-3", 4: "grid-cols-2 sm:grid-cols-4" }[columns];
  return (
    <fieldset aria-describedby={error ? `g-${name}-error` : undefined}>
      <legend className="mb-2 text-sm font-medium text-ink">{legend}</legend>
      <div className={cn("grid gap-2", grid)}>
        {options.map((o) => (
          <label
            key={o.value}
            className="flex cursor-pointer items-start gap-3 rounded-control border border-line bg-white p-3 text-sm has-[:checked]:border-jolt has-[:checked]:bg-jolt-50 has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-jolt/10"
          >
            <input type={type} name={name} value={o.value} defaultChecked={selected.includes(o.value)} className="mt-0.5 size-4 accent-[var(--color-jolt)]" />
            <span>
              <span className="font-medium text-ink">{o.label}</span>
              {o.description && <span className="mt-0.5 block text-xs text-muted">{o.description}</span>}
            </span>
          </label>
        ))}
      </div>
      {error && <FieldError id={`g-${name}-error`}>{error}</FieldError>}
    </fieldset>
  );
}

export function StepFooter({ backHref, pending, label = "حفظ ومتابعة", formError }: { backHref?: string; pending: boolean; label?: string; formError?: string }) {
  return (
    <div className="space-y-3 border-t border-line/70 pt-5">
      {formError && <FieldError>{formError}</FieldError>}
      <div className="flex items-center justify-between gap-3">
        {backHref ? (
          <Link href={backHref} className={buttonVariants({ variant: "ghost" })}>
            <ArrowRight aria-hidden /> السابق
          </Link>
        ) : <span />}
        <Button type="submit" size="lg" loading={pending}>
          {label} <ArrowLeft aria-hidden />
        </Button>
      </div>
    </div>
  );
}

/** Shows the action's success message (edit pages return {ok:true, message}) as a toast. */
export function useSavedToast(state: StepState) {
  useEffect(() => {
    if (state.ok && state.message) toast.success(state.message);
  }, [state]);
}
