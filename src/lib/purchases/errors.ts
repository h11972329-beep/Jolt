// Arabic for the message codes the purchase RPCs (0043–0045) raise to owners, suppliers and admins.
const MESSAGES: Record<string, string> = {
  METHOD_REQUIRED: "فعّل طريقة دفع واحدة على الأقل",
  DEPOSIT_PCT: "نسبة العربون بين 10% و90%",
  DEPOSIT_NEEDS_PREPAY: "العربون يحتاج تفعيل التحويل البنكي أو الدفع الإلكتروني",
  IBAN_INVALID: "رقم الآيبان يبدأ بـ SA ويتبعه 22 رقماً",
  BENEFICIARY_INVALID: "اكتب اسم المستفيد كما في الحساب البنكي",
  BANK_INVALID: "اكتب اسم البنك",
  LINK_INVALID: "رابط الدفع يجب أن يبدأ بـ https://",
  PAYOUT_REQUIRED: "أضف بيانات الحساب البنكي أو رابط الدفع",
  NOTE_REQUIRED: "اكتب سبب الإعادة",
  ADMIN_ONLY: "هذا الإجراء لإدارة Jolt فقط",
  NO_ACCESS: "الشراء متاح للمشتركين في باقة تشمل أسعار شركاء Jolt",
  NOT_FOUND: "الطلب أو المنتج غير متاح",
  NEGOTIABLE_ONLY: "سعر هذا المنتج بالتفاوض، أرسل استفساراً للمورد",
  VARIANT_REQUIRED: "اختر الخيار المناسب من المنتج",
  VARIANT_INVALID: "الخيار المحدد غير متاح",
  QTY_INVALID: "الكمية غير صالحة لهذا المنتج",
  CITY_NOT_SERVED: "المورد لا يخدم هذه المدينة",
  DELIVERY_UNAVAILABLE: "التوصيل غير متاح لهذه المدينة",
  INSTALLATION_UNAVAILABLE: "التركيب غير متاح لهذه المدينة",
  METHOD_UNAVAILABLE: "طريقة الدفع المختارة غير متاحة لدى المورد",
  PRICE_MISSING: "لا يوجد سعر لهذا المنتج، تواصل مع المورد",
  ADDRESS_INVALID: "اكتب عنوان التوصيل (5–300 حرف)",
  NOTE_TOO_LONG: "الملاحظة أطول من 500 حرف",
  RATE_LIMITED: "أرسلت طلبات كثيرة، حاول بعد ساعة",
  PRICE_CHANGED: "تغيّر السعر منذ عرضه عليك، راجع الإجمالي الجديد ثم أكّد الطلب",
  OUT_OF_STOCK: "الكمية المتوفرة لا تكفي لهذا الطلب",
  BAD_STATE: "لا يمكن تنفيذ هذا الإجراء في حالة الطلب الحالية",
  AMOUNT_INVALID: "المبلغ غير صالح",
  DATES_INVALID: "تاريخ التسليم غير صالح",
  FILE_INVALID: "أرفق إيصال الدفع صورة أو PDF حتى 5 ميجابايت",
  FILE_MISSING: "تعذّر رفع الإيصال، حاول مرة أخرى",
  PAYMENT_PENDING: "لا يمكن إكمال الطلب قبل تأكيد المورد استلام كامل المبلغ",
  REASON_REQUIRED: "اكتب السبب (3–300 حرف)",
  TOO_MANY_FILES: "أرفقت 5 إيصالات لهذا الطلب، وهو الحد الأقصى",
  INQUIRY_LOCKED: "انتهت مدة المحادثة لهذا الطلب",
  NEGOTIATION_OPEN: "لديك تفاوض مفتوح على هذا المنتج",
  PRICE_INVALID: "اكتب سعراً صحيحاً للوحدة",
  NOT_YOUR_TURN: "بانتظار رد الطرف الآخر",
  TOO_MANY_OFFERS: "وصل التفاوض إلى 20 عرضاً، اقبل آخر عرض أو أنهِ التفاوض",
  LEAD_DAYS_INVALID: "مدة التسليم غير صالحة (0–120 يوماً)",
  VALIDITY_INVALID: "صلاحية العرض من يوم إلى 30 يوماً",
  QUOTE_EXPIRED: "انتهت صلاحية عرض السعر أو تم استخدامه",
  QUOTE_LOCKED: "سعر هذا الطلب ثابت بعرض سعر ملزم",
};
export const PURCHASE_FALLBACK = "تعذّر تنفيذ الطلب، حاول مرة أخرى";
const CODE = new RegExp(`\\b(${Object.keys(MESSAGES).sort((a, b) => b.length - a.length).join("|")})\\b`);

/** Arabic for a purchase error code found anywhere in a Postgres/PostgREST message. */
export function purchaseErrorMessage(raw: string | null | undefined): string {
  const m = (raw ?? "").match(CODE);
  return m ? MESSAGES[m[1]] : PURCHASE_FALLBACK;
}
