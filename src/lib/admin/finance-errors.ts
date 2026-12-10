const MESSAGES: Record<string, string> = {
  BANK_ACCOUNT_CHANGED: "تغيّر الحساب البنكي أو لم يعد موثّقاً منذ إنشاء التحويل. ارفضه ليُعاد إنشاؤه.",
  FUNDS_CHANGED: "تغيّر الرصيد المتاح منذ إنشاء التحويل (استرداد أو اعتراض). ارفضه ليُعاد إنشاؤه.",
  REFERENCE_REQUIRED: "أدخل مرجع التحويل البنكي.",
  REFERENCE_USED: "هذا المرجع مسجّل من قبل.",
  NOT_PAYABLE: "الحجز لا ينتظر دفعاً.",
  NOT_FOUND: "العنصر غير موجود أو تغيّرت حالته.",
  DISPUTE_OPEN: "يوجد اعتراض مفتوح على هذه الدفعة.",
  BAD_TRANSITION: "تغيّرت الحالة، حدّث الصفحة.",
  AMOUNT_INVALID: "المبلغ غير صحيح.",
  DECISION_INVALID: "طلب غير صالح.",
  NOT_IN_REVIEW: "تمت مراجعة هذا الإيصال مسبقاً",
  IBAN_REQUIRED: "لم يُدخل الضيف آيبانه بعد.",
  REASON_REQUIRED: "اكتب سبب الرفض.",
};

/** The admin-facing message for a finance RPC error (its message is the code). */
export function financeErrorMessage(error: { message?: string } | null | undefined): string {
  const code = error?.message?.match(/[A-Z_]{5,}/)?.[0];
  return (code && MESSAGES[code]) || "تعذّر تنفيذ العملية، حاول مرة أخرى.";
}
