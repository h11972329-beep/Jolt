const MESSAGES: Record<string, string> = {
  SERVICES_CLOSED: "طلب الخدمات غير متاح لهذا الشاليه حالياً",
  SERVICE_UNAVAILABLE: "هذه الخدمة لم تعد متاحة لهذا الشاليه",
  NO_COMMISSION_RULE: "طلب هذه الخدمة غير متاح حالياً",
  ONLINE_UNAVAILABLE: "الدفع الإلكتروني متاح قريباً، اختر الدفع نقداً",
  METHOD_INVALID: "اختر طريقة الدفع",
  CASH_NOT_ACCEPTED: "مقدم هذه الخدمة لا يقبل الدفع نقداً",
  TIME_INVALID: "اختر وقتاً خلال الأيام الـ 14 القادمة، وضمن مدة إقامتك إن طلبت من رابط الحجز",
  NOT_AVAILABLE_AT_TIME: "الخدمة غير متاحة في هذا الوقت، اختر وقتاً آخر",
  TOO_MANY_ORDERS: "لديك 3 طلبات تنتظر الرد، انتظر رد المزود",
  NOTES_TOO_LONG: "الملاحظات 300 حرف كحد أقصى",
  NOTE_TOO_LONG: "سبب الرفض 300 حرف كحد أقصى",
  MESSAGE_INVALID: "اكتب رسالة من 1 إلى 1000 حرف",
  ORDER_CLOSED: "انتهت المراسلة في هذا الطلب",
  MESSAGE_RATE_LIMIT: "أرسلت رسائل كثيرة، حاول بعد قليل",
  BAD_TRANSITION: "تغيّرت حالة الطلب، حدّث الصفحة",
  NOT_FOUND: "الطلب غير موجود",
  EXPIRED: "انتهت مهلة الرد على هذا الطلب",
  OTP_INVALID: "الرمز غير صحيح",
  OTP_EXPIRED: "انتهت صلاحية الرمز، اطلب رمزاً جديداً",
  OTP_LOCKED: "تجاوزت عدد المحاولات، اطلب رمزاً جديداً",
  OTP_RATE_LIMIT: "طلبت رموزاً كثيرة، حاول بعد 15 دقيقة",
  PHONE_INVALID: "رقم جوال سعودي يبدأ بـ 05",
  NAME_INVALID: "اكتب اسمك",
};
const CODE = new RegExp(`\\b(${Object.keys(MESSAGES).sort((a, b) => b.length - a.length).join("|")})\\b`);

/** Arabic copy for an order error code, found anywhere in a Postgres/PostgREST message. */
export function orderErrorMessage(raw: string | null | undefined): string {
  const m = (raw ?? "").match(CODE);
  return m ? MESSAGES[m[1]] : "حدث خطأ غير متوقع، حاول مرة أخرى";
}
