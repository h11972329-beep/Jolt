import * as React from "react";
import * as LabelPrimitive from "@radix-ui/react-label";
import { cn } from "@/lib/cn";

export function Label({
  className,
  required,
  children,
  ...props
}: React.ComponentProps<typeof LabelPrimitive.Root> & { required?: boolean }) {
  return (
    <LabelPrimitive.Root className={cn("mb-1.5 inline-block text-sm font-medium text-ink", className)} {...props}>
      {children}
      {required && <span className="ms-1 text-danger" aria-hidden>*</span>}
    </LabelPrimitive.Root>
  );
}
