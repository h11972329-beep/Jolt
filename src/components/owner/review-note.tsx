/** Jolt's note to the owner when a chalet was sent back for changes or suspended (properties.review_note). */
export function ReviewNote({ status, note }: { status: string; note: string | null }) {
  if (!note || (status !== "draft" && status !== "suspended")) return null;
  const suspended = status === "suspended";
  return (
    <div role="note" className={suspended ? "rounded-control bg-red-50 px-3 py-2 text-sm text-red-800" : "rounded-control bg-amber-50 px-3 py-2 text-sm text-amber-900"}>
      <p className="font-semibold">{suspended ? "أوقف فريق Jolt هذا الشاليه" : "أعاد فريق Jolt الشاليه للتعديل"}</p>
      <p>{note}</p>
    </div>
  );
}
