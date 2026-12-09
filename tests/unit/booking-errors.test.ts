import { bookingErrorMessage } from "@/lib/booking/errors";

test("maps each database code to Arabic copy", () => {
  expect(bookingErrorMessage("DATES_TAKEN")).toBe("هذه التواريخ حُجزت للتو، اختر تواريخ أخرى");
  expect(bookingErrorMessage("ERROR: DATES_TAKEN (SQLSTATE 23514)")).toBe("هذه التواريخ حُجزت للتو، اختر تواريخ أخرى");
  expect(bookingErrorMessage("OTP_INVALID")).toBe("الرمز غير صحيح");
  expect(bookingErrorMessage("OTP_RATE_LIMIT")).toBe("طلبت رموزاً كثيرة، حاول بعد 15 دقيقة");
  expect(bookingErrorMessage("BOOKINGS_CLOSED")).toBe("الحجز غير مفعّل لهذا الشاليه بعد");
  expect(bookingErrorMessage("MIN_NIGHTS")).toBe("أقل مدة للحجز في هذه الأيام أطول مما اخترت");
  expect(bookingErrorMessage("something else")).toBe("حدث خطأ غير متوقع، حاول مرة أخرى");
});

test("OTP_INVALID is not mistaken for a longer code that contains it", () => {
  expect(bookingErrorMessage("OTP_EXPIRED")).toBe("انتهت صلاحية الرمز، اطلب رمزاً جديداً");
  expect(bookingErrorMessage("TOO_MANY_REQUESTS")).toBe("لديك 3 طلبات مفتوحة، انتظر رد المالك");
});

test("payment errors read plainly", () => {
  expect(bookingErrorMessage("PAYMENTS_CLOSED")).toBe("الدفع الإلكتروني غير متاح الآن، حاول بعد قليل");
  expect(bookingErrorMessage("NOT_CANCELLABLE")).toBe("لا يمكن إلغاء هذا الحجز الآن");
});
