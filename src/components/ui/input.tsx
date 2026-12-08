import * as React from "react";
import { cn } from "@/lib/cn";

export const fieldClass =
  "w-full rounded-control border border-line bg-white px-4 text-[15px] text-ink placeholder:text-muted/70 transition-colors focus:border-jolt focus:outline-none focus:ring-4 focus:ring-jolt/10 disabled:bg-canvas disabled:opacity-70 aria-[invalid=true]:border-danger aria-[invalid=true]:focus:ring-danger/10";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  error?: string;
}

export function Input({ className, error, id, ...props }: InputProps) {
  const autoId = React.useId();
  const inputId = id ?? autoId;
  return (
    <div className="w-full">
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${inputId}-error` : undefined}
        className={cn(fieldClass, "h-11", className)}
        {...props}
      />
      {error && <FieldError id={`${inputId}-error`}>{error}</FieldError>}
    </div>
  );
}

export function FieldError({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <p id={id} role="alert" className="mt-1.5 text-sm text-danger">
      {children}
    </p>
  );
}
