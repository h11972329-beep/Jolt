import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";

const buttonCva = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-control font-semibold transition-all duration-150 disabled:pointer-events-none disabled:opacity-55 active:scale-[0.98] [&_svg]:size-[1.1em] [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-jolt text-white shadow-soft hover:bg-jolt-600",
        success: "bg-success text-white shadow-soft hover:brightness-95",
        outline: "border border-line bg-white text-ink hover:border-jolt hover:text-jolt",
        ghost: "text-ink hover:bg-ink/5",
        danger: "bg-danger text-white shadow-soft hover:brightness-95",
        gold: "bg-gold text-white shadow-soft hover:brightness-95",
      },
      size: {
        sm: "h-9 px-3 text-sm",
        md: "h-11 px-5 text-[15px]",
        lg: "h-13 px-7 text-base",
        icon: "size-10",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

/** Button classes; a `className` here is merged (tailwind-merge), so e.g. `hidden` overrides the base `inline-flex`. */
export function buttonVariants(props?: Parameters<typeof buttonCva>[0]): string {
  return cn(buttonCva(props));
}

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonCva> {
  asChild?: boolean;
  loading?: boolean;
}

export function Button({ className, variant, size, asChild, loading, disabled, children, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={asChild ? undefined : disabled || loading}
      aria-busy={loading ? true : undefined}
      {...props}
    >
      {asChild ? (
        children
      ) : (
        <>
          {loading && <Loader2 className="animate-spin" aria-hidden />}
          {children}
        </>
      )}
    </Comp>
  );
}
