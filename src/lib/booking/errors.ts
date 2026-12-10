const MESSAGES: Record<string, string> = {
  DATES_TAKEN: "هذه التواريخ حُجزت للتو، اختر تواريخ أخرى",
  UNAVAILABLE: "بعض الأيام المختارة غير متاحة",
  MIN_NIGHTS: "أقل مدة للحجز في هذه الأيام أطول مما اخترت",
  TOO_LONG: "أقصى مدة للحجز 30 ليلة",
  DATES_INVALID: "اختر تواريخ صحيحة من اليوم فصاعداً",
  NO_PRICE: "لا يوجد سعر لهذه الأيام، تواصل مع المالك",
  PERIOD_INVALID: "اختر فترة من القائمة",
  BOOKINGS_CLOSED: "الحجز غير مفعّل لهذا الشاليه بعد",
  PAYMENTS_CLOSED: "الدفع الإلكتروني غير متاح الآن، حاول بعد قليل",
  NOT_CANCELLABLE: "لا يمكن إلغاء هذا الحجز الآن",
  OTP_INVALID: "الرمز غير صحيح",
  OTP_EXPIRED: "انتهت صلاحية الرمز، اطلب رمزاً جديداً",
  OTP_LOCKED: "تجاوزت عدد المحاولات، اطلب رمزاً جديداً",
  OTP_RATE_LIMIT: "طلبت رموزاً كثيرة، حاول بعد 15 دقيقة",
  TOO_MANY_REQUESTS: "لديك 3 طلبات مفتوحة، انتظر رد المالك",
  PHONE_INVALID: "رقم جوال سعودي يبدأ بـ 05",
  EMAIL_INVALID: "اكتب بريداً إلكترونياً صحيحاً",
  NAME_INVALID: "اكتب اسمك",
  GUESTS_INVALID: "عدد الضيوف أكبر من سعة الشاليه",
  NOTES_TOO_LONG: "الملاحظات 500 حرف كحد أقصى",
  BAD_TRANSITION: "تغيّرت حالة الحجز، حدّث الصفحة",
  NOT_FOUND: "الحجز غير موجود",
  REASON_REQUIRED: "اكتب سبب الإلغاء ليصل للضيف",
  TOO_LATE_TO_CANCEL: "لا يمكن الإلغاء خلال الساعتين قبل موعد الدخول",
};
const CODE = new RegExp(`\\b(${Object.keys(MESSAGES).sort((a, b) => b.length - a.length).join("|")})\\b`);

/** Arabic copy for a booking error code, found anywhere in a Postgres/PostgREST message. */
export function bookingErrorMessage(raw: string | null | undefined): string {
  const m = (raw ?? "").match(CODE);
  return m ? MESSAGES[m[1]] : "حدث خطأ غير متوقع، حاول مرة أخرى";
}
