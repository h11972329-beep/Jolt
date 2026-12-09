import type { BadgeTone } from "@/components/ui/badge";

type StatusMap<K extends string> = Record<K, { label: string; tone: BadgeTone }>;

export type BookingStatus =
  | "pending_payment" | "pending_approval" | "confirmed" | "rejected" | "cancelled" | "completed" | "expired";
export type OrderStatus =
  | "pending_payment" | "awaiting_provider" | "accepted" | "rejected" | "expired"
  | "on_the_way" | "arrived" | "completed" | "cancelled" | "refunded";
export type PaymentStatus =
  | "initiated" | "receipt_review" | "paid" | "failed" | "refunded" | "partially_refunded" | "disputed";

export type ServiceStatus = "pending_review" | "active" | "inactive";
export const SERVICE_STATUS: StatusMap<ServiceStatus> = {
  pending_review: { label: "قيد المراجعة", tone: "amber" },
  active: { label: "منشورة", tone: "green" },
  inactive: { label: "معادة للتعديل", tone: "red" },
};

export const BOOKING_STATUS: StatusMap<BookingStatus> = {
  pending_payment: { label: "بانتظار الدفع", tone: "amber" },
  pending_approval: { label: "بانتظار الموافقة", tone: "amber" },
  confirmed: { label: "مؤكد", tone: "green" },
  rejected: { label: "مرفوض", tone: "red" },
  cancelled: { label: "ملغي", tone: "red" },
  completed: { label: "مكتمل", tone: "blue" },
  expired: { label: "منتهي", tone: "gray" },
};

export const ORDER_STATUS: StatusMap<OrderStatus> = {
  pending_payment: { label: "بانتظار الدفع", tone: "amber" },
  awaiting_provider: { label: "بانتظار رد المزود", tone: "amber" },
  accepted: { label: "مقبول", tone: "green" },
  rejected: { label: "مرفوض", tone: "red" },
  expired: { label: "انتهت المهلة", tone: "gray" },
  on_the_way: { label: "في الطريق", tone: "blue" },
  arrived: { label: "وصل المزود", tone: "blue" },
  completed: { label: "مكتمل", tone: "green" },
  cancelled: { label: "ملغي", tone: "red" },
  refunded: { label: "مسترد", tone: "gray" },
};

export const PAYMENT_STATUS: StatusMap<PaymentStatus> = {
  initiated: { label: "بانتظار الدفع", tone: "amber" },
  receipt_review: { label: "إيصال قيد التحقق", tone: "amber" },
  paid: { label: "مدفوع", tone: "green" },
  failed: { label: "فشل الدفع", tone: "red" },
  refunded: { label: "مسترد", tone: "gray" },
  partially_refunded: { label: "مسترد جزئياً", tone: "gray" },
  disputed: { label: "نزاع", tone: "red" },
};

export type PropertyStatus = "draft" | "pending_review" | "active" | "suspended";

export const PROPERTY_STATUS: StatusMap<PropertyStatus> = {
  draft: { label: "مسودة", tone: "gray" },
  pending_review: { label: "قيد المراجعة", tone: "amber" },
  active: { label: "نشط", tone: "green" },
  suspended: { label: "موقوف", tone: "red" },
};
