"use client";
import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input, type InputProps } from "@/components/ui/input";

export function PasswordInput(props: Omit<InputProps, "type">) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={shown ? "text" : "password"} dir="ltr" className="pe-12 text-end" />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-pressed={shown}
        aria-label={shown ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
        className="absolute end-1 top-1 grid size-9 place-items-center rounded-control text-muted hover:text-jolt focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-jolt/10"
      >
        {shown ? <EyeOff className="size-5" aria-hidden /> : <Eye className="size-5" aria-hidden />}
      </button>
    </div>
  );
}
