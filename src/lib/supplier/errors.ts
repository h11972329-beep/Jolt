/** Arabic copy for the codes the supplier RPCs raise (0038, 0039). */
const MESSAGES: Record<string, string> = {
  NOT_SUPPLIER: "هذا الحساب ليس حساب مورد",
  HAS_INQUIRIES: "لا يمكن حذف منتج عليه استفسارات، يمكنك إخفاؤه بدلاً من ذلك",
  NOT_YOUR_PRODUCT: "لم نجد هذا المنتج في متجرك",
  ADMIN_ONLY: "هذا الإجراء من صلاحية فريق Jolt",
  BAD_CITY: "اختر مدينة من القائمة",
  DUPLICATE_CITY: "كل مدينة تُضاف مرة واحدة",
  AREAS_REQUIRED: "اختر مدينة واحدة على الأقل",
  TERMS_REQUIRED: "أكمل الضمان وشروط البيع وسياسة الاسترجاع",
  INCOMPLETE: "أكمل البيانات المطلوبة أولاً",
  AGREEMENT_REQUIRED: "وافق على شروط الموردين قبل الإرسال",
  BAD_TRANSITION: "لا يمكن تنفيذ هذا الإجراء على حالته الحالية",
  NOTE_REQUIRED: "اكتب سبباً واضحاً للمورد",
  SUPPLIER_NOT_APPROVED: "يمكنك النشر بعد اعتماد متجرك",
  PARTNER_NOT_BELOW_BASE: "سعر المشترك يجب أن يكون أقل من السعر الأساسي",
  BAD_CATEGORY: "اختر قسماً متاحاً",
  BAD_SPECS: "راجع المواصفات: لكل سطر اسم وقيمة",
  TOO_MANY_PHOTOS: "الحد الأقصى 10 صور",
  TOO_MANY_VARIANTS: "الحد الأقصى 30 خياراً",
  BAD_PATH: "تعذر حفظ الصورة، حاول مرة أخرى",
  CITY_NOT_SERVED: "هذه المدينة غير مفعّلة لهذه الخدمة في مدن متجرك",
  ENDS_AT_REQUIRED: "حدد تاريخ انتهاء العرض",
  BEYOND_VALIDITY: "ينتهي العرض بعد تاريخ صلاحية الأسعار، عدّل أحدهما",
  BAD_OFFER: "قيمة العرض غير صحيحة لهذا السعر",
  NO_INSTALLATION: "فعّل التركيب للمنتج أولاً",
  OFFER_OVERLAP: "يوجد عرض آخر من النوع نفسه في الفترة نفسها",
  OFFER_EXCEEDS_PRICE: "يوجد عرض خصم أكبر من السعر الجديد، عدّل العرض أو احذفه أولاً",
  OFFER_FLAGGED: "أوقف فريق Jolt هذا العرض، تواصل مع الدعم لمراجعته",
  STORE_IN_REVIEW: "متجرك قيد المراجعة، يمكنك التعديل بعد قرار فريق Jolt",
  NOT_FOUND: "لم نجد المطلوب",
};

export function supplierErrorMessage(e: { code?: string; message?: string } | null | undefined): string {
  const key = Object.keys(MESSAGES).find((k) => e?.message?.includes(k));
  if (key) return MESSAGES[key];
  if (e?.code === "23514") return "راجع البيانات المدخلة";
  return "تعذر الحفظ، حاول مرة أخرى";
}

/** The publish check's codes (product_missing, 0039) in the supplier's words. */
export const MISSING_LABEL: Record<string, string> = {
  category: "القسم", description: "الوصف", photos: "صورة واحدة على الأقل", price: "السعر", stock: "حالة المخزون",
  cities: "مدينة يخدمها المنتج", terms: "شروط البيع والاسترجاع", warranty: "الضمان", supplier_not_approved: "اعتماد المتجر",
};
export const missingText = (codes: string[]) => codes.map((c) => MISSING_LABEL[c] ?? c).join("، ");

/** INCOMPLETE errors carry the missing codes in their detail. */
export function incompleteMessage(e: { message?: string; details?: string | null } | null | undefined): string | null {
  if (!e?.message?.includes("INCOMPLETE") || !e.details) return null;
  return `أكمل قبل النشر: ${missingText(e.details.split(","))}`;
}
