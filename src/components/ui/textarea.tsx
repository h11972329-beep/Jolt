import * as React from "react";
import { cn } from "@/lib/cn";
import { FieldError, fieldClass } from "./input";

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  error?: string;
}

export function Textarea({ className, error, id, ...props }: TextareaProps) {
  const autoId = React.useId();
  const fieldId = id ?? autoId;
  return (
    <div className="w-full">
      <textarea
        id={fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${fieldId}-error` : undefined}
        className={cn(fieldClass, "min-h-28 py-3 leading-relaxed", className)}
        {...props}
      />
      {error && <FieldError id={`${fieldId}-error`}>{error}</FieldError>}
    </div>
  );
}
