"use client";
import { useEffect, useRef } from "react";
import { mergeDraft } from "@/lib/onboarding/draft";

type Values = Record<string, string | string[]>;
type Stored = { at: string; values: Values };

function readForm(form: HTMLFormElement): Values {
  const out: Values = {};
  const fd = new FormData(form);
  for (const key of new Set(fd.keys())) {
    if (key.startsWith("$")) continue;
    const all = fd.getAll(key).filter((v): v is string => typeof v === "string");
    out[key] = all.length > 1 ? all : (all[0] ?? "");
  }
  // Unchecked checkbox groups must be remembered as empty.
  form.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name]').forEach((el) => {
    if (!(el.name in out)) out[el.name] = [];
  });
  return out;
}

function writeForm(form: HTMLFormElement, values: Values) {
  for (const [name, value] of Object.entries(values)) {
    const list = Array.isArray(value) ? value : [value];
    const els = Array.from(form.elements).filter(
      (el): el is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement => "name" in el && (el as HTMLInputElement).name === name,
    );
    els.forEach((el, i) => {
      if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) el.checked = list.includes(el.value);
      else if (el instanceof HTMLInputElement && el.type === "file") return;
      else if (list[i] !== undefined) el.value = list[i];
    });
  }
}

/**
 * A form that keeps unsaved typing in localStorage (per property and step) and restores it when the
 * owner comes back, unless the step was saved after that typing. A null storageKey keeps nothing (bank details).
 */
export function DraftForm({
  storageKey, savedAt, action, children, className,
}: { storageKey: string | null; savedAt: string; action: (form: FormData) => void; children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const form = ref.current;
    if (!form || !storageKey) return;
    let stored: Stored | null = null;
    try { stored = JSON.parse(localStorage.getItem(storageKey) ?? "null"); } catch {}
    const restore = mergeDraft<Values>({}, stored?.values ?? null, savedAt, stored?.at ?? null);
    if (Object.keys(restore).length) writeForm(form, restore);
    else localStorage.removeItem(storageKey);

    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        try { localStorage.setItem(storageKey, JSON.stringify({ at: new Date().toISOString(), values: readForm(form) })); } catch {}
      }, 600);
    };
    // Submitting hands the values to the server (kept in state on error), so the local copy is no longer needed.
    const clear = () => { clearTimeout(timer); localStorage.removeItem(storageKey); };
    form.addEventListener("input", save);
    form.addEventListener("change", save);
    form.addEventListener("submit", clear);
    return () => {
      clearTimeout(timer);
      form.removeEventListener("input", save);
      form.removeEventListener("change", save);
      form.removeEventListener("submit", clear);
    };
  }, [storageKey, savedAt]);

  return (
    <form ref={ref} action={action} noValidate className={className}>
      {children}
    </form>
  );
}
