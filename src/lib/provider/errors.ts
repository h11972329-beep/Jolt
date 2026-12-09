const MESSAGES: Record<string, string> = {
  INCOMPLETE: "أكمل الخطوات المطلوبة قبل الإرسال",
  PLAN_REQUIRED: "ربط الخدمات متاح في خطة بريميوم",
  NOT_IN_CITY: "هذه الخدمة لا تغطي مدينة شاليهك",
  SERVICE_UNAVAILABLE: "الخدمة غير متاحة حالياً",
  NO_IMAGES: "أضف صورة واحدة للخدمة على الأقل",
  NOTE_REQUIRED: "اكتب سبباً واضحاً للمورد",
  BAD_TRANSITION: "لا يمكن تنفيذ هذا الإجراء على حالته الحالية",
  ADMIN_ONLY_FIELD: "هذا التعديل من صلاحية فريق Jolt",
};

/** Maps a database error (its message carries our code) to Arabic copy. */
export function providerErrorMessage(e: { code?: string; message?: string } | null | undefined): string {
  const key = Object.keys(MESSAGES).find((k) => e?.message?.includes(k) || e?.code === k);
  return key ? MESSAGES[key] : "تعذر الحفظ، حاول مرة أخرى";
}
