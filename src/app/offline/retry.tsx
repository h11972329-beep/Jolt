"use client";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";

export function RetryButton() {
  return <Button type="button" onClick={() => location.reload()}><RotateCw aria-hidden /> إعادة المحاولة</Button>;
}
