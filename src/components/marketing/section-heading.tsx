import { cn } from "@/lib/cn";

export function SectionHeading({ eyebrow, title, lead, className }: { eyebrow?: string; title: string; lead?: string; className?: string }) {
  return (
    <div className={cn("mx-auto max-w-2xl text-center", className)}>
      {eyebrow && <p className="text-sm font-semibold text-jolt">{eyebrow}</p>}
      <h2 className="mt-2 text-balance text-3xl font-bold leading-tight text-ink sm:text-4xl">{title}</h2>
      {lead && <p className="mt-4 text-pretty text-base leading-8 text-muted sm:text-lg">{lead}</p>}
    </div>
  );
}
