# Jolt — منصة إدارة حجوزات الشاليهات والخدمات الإضافية

منصة SaaS عربية لأصحاب الشاليهات والاستراحات والفلل: صفحة حجز خاصة لكل عقار، رابط و QR للمشاركة،
وسوق خدمات إضافية يقدمها موردون مستقلون مع نظام عمولات ودفتر مالي دقيق.

- وثيقة التصميم: [`docs/superpowers/specs/2026-12-08-jolt-platform-design.md`](docs/superpowers/specs/2026-12-08-jolt-platform-design.md)
- خطط التنفيذ: [`docs/superpowers/plans/`](docs/superpowers/plans/)

## التقنيات
Next.js 16 · React 19 · TypeScript · Tailwind CSS v4 · Radix UI · Supabase (PostgreSQL + Auth + Storage + Realtime) · Vitest

## التشغيل محلياً

```bash
npm install
cp .env.example .env.local   # ثم املأ مفاتيح Supabase
npm run dev                  # http://localhost:3000  — النظام التصميمي على /design
```

### الاختبارات

```bash
npm test                     # اختبارات الوحدات والمكونات
bash scripts/db-reset.sh     # ينشئ قاعدة jolt_test على PostgreSQL 16 المحلي ويطبق الترحيلات
npm run test:db              # اختبارات قاعدة البيانات: العزل (RLS)، منع تداخل الحجوزات، الدفتر المالي، المفاتيح
npm run build && npm run test:e2e   # اختبار المتصفح (Playwright)
```

`supabase/shim/auth_shim.sql` يحاكي مخطط `auth` الخاص بـ Supabase **للاختبار المحلي فقط** ولا يُنشر أبداً.

## النشر على Supabase

```bash
supabase link --project-ref <project-ref>
supabase db push             # يطبق supabase/migrations/* فقط
```

بعد أول تسجيل لحسابك، امنحه دور مدير المنصة من SQL Editor:

```sql
insert into public.user_roles (user_id, role_id)
select '<your-user-id>', id from public.roles where key = 'super_admin';
```

## الحسابات والأدوار

- **المالك** يسجّل من `/signup/owner`، و**مقدم الخدمة** من `/signup/provider`. يغلق المفتاحان `owner_signup` و`provider_signup` التسجيل، حتى لو جاءت المحاولة مباشرة عبر Supabase Auth.
- بعد الدخول يذهب كل مستخدم إلى لوحته: `/owner` أو `/provider` أو `/admin`.
- **مدير المنصة (super_admin)** لا يُنشأ من الموقع أبداً. سجّل حساباً عادياً، ثم شغّل في SQL Editor في Supabase:

```sql
insert into public.user_roles (user_id, role_id)
select u.id, r.id from public.users u, public.roles r
where u.email = 'admin@example.com' and r.key = 'super_admin'
on conflict do nothing;
```

- **إيقاف حساب:** `update public.users set status = 'suspended' where email = '...';`. عند الدخول التالي يُسجَّل خروجه وتظهر له رسالة الإيقاف.
- **تأكيد البريد:** يُنصح بتعطيله من لوحة Supabase (Authentication ← Sign In / Providers ← Email ← Confirm email) إلى أن يُربط مزود بريد، لأن البريد المدمج لا يصل إلا لأعضاء فريق المشروع. الكود يعمل في الحالتين: عند تفعيله تظهر رسالة "أرسلنا رابط تأكيد إلى بريدك".
- **روابط البريد:** أضف `https://<نطاقك>/auth/callback**` (بالنجمتين، لأن الرابط يحمل `?next=`) إلى Authentication ← URL Configuration ← Redirect URLs، واضبط Site URL على نطاقك.

## مفاتيح التشغيل (feature_flags)
تبدأ كلها في الوضع الآمن: `stay_bookings`، `online_payments`، `services_marketplace`، `public_marketing` مغلقة.
لا يستقبل أي عقار حجوزات إلا إذا فعّل مدير المنصة `bookings_enabled` بعد التحقق من الترخيص.

## التكاملات الخارجية وما تحتاجه

| التكامل | المفاتيح | ما يفعّله | بدونه |
|---|---|---|---|
| Supabase | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | قاعدة البيانات والمصادقة والصور | لا يعمل التطبيق |
| آيبان Jolt | `JOLT_IBAN`, `JOLT_BENEFICIARY_NAME` | الدفع بالتحويل البنكي | الدفع مغلق |
| Anthropic API | `ANTHROPIC_API_KEY` | قراءة إيصالات التحويل آلياً | مراجعة يدوية لكل إيصال |
| ميسّر | `MOYASAR_SECRET_KEY`, `MOYASAR_PUBLISHABLE_KEY` | الدفع بالبطاقات (بعد التعاقد) | التحويل البنكي فقط |
| SMS (Unifonic / Msegat / Taqnyat) | `SMS_PROVIDER`, `SMS_API_KEY` | رموز التحقق والإشعارات النصية | الرمز يظهر في السجل (تطوير فقط) |
| البريد (Resend) | `RESEND_API_KEY` | إشعارات البريد | تُسجل كـ skipped |
| WhatsApp Business | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` | إشعارات واتساب بقوالب معتمدة | تُسجل كـ skipped |
