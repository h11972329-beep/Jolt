/** A form's fields as strings; the names in `lists` keep every value (checkbox groups), even when none is sent. */
export function formValues(form: FormData, lists: string[] = []): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const key of new Set(form.keys())) {
    if (key.startsWith("$")) continue;
    const all = form.getAll(key).filter((v): v is string => typeof v === "string");
    out[key] = lists.includes(key) ? all : (all[0] ?? "");
  }
  for (const key of lists) if (!(key in out)) out[key] = [];
  return out;
}
