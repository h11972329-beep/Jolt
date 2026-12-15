# Provider districts and earnings visual — plan

**Spec:** docs/superpowers/specs/2026-12-15-districts-earnings-design.md · Native (inline) execution.

### Task 1: Migration 0049_districts (DB)
- `districts(id serial, city_id fk cities, name_ar 2..60, active default true, unique(city_id,name_ar))`, select for anon+authenticated.
- `properties.district_id int null fk districts`; BEFORE INSERT/UPDATE trigger → DISTRICT_INVALID unless district active and in city
  (only checked when district_id or city_id changes and district_id not null).
- `provider_district_rates(provider_id, district_id, delivery_fee 0..100000, travel_minutes 1..600, pk)`; RLS: provider own
  rows (my_provider_id()) for select/insert/update/delete, admin select; trigger → DISTRICT_INVALID unless provider covers the district's city.
- `admin_save_district(p_id, p_city, p_name, p_active) returns int` (ADMIN_ONLY, DISTRICT_NAME_INVALID, DISTRICT_EXISTS, NOT_FOUND).
- Redefine services_for_property, guest_services, order_context: left join active-district rate, coalesce with city values.
- Tests tests/db/districts.test.ts: admin save/dup/non-admin; property district wrong city refused; provider rate outside coverage
  refused; guest_services/services_for_property return district values, fall back when district off or no rate.

### Task 2: Library + admin
- errors.ts codes; Reference gains `districts: {id, cityId, name}[]` (active); oversight: `District` mapper, `districtSchema`, `adminDistricts(city)`, `saveDistrict` action (revalidateTag onboarding_reference).
- /admin/cities/[id] page: district rows + new district form; link from CityRow.

### Task 3: Owner + provider forms
- DetailsForm: district select filtered by selected city; parseDetails optional `district` → districtId; detailsRow writes district_id.
- CoverageForm: under each checked city, optional per-district fee/minutes; parseCoverage returns districtRates; save upserts/deletes provider_district_rates.

### Task 4: Earnings visual
- `EarningsVisual` client component replaces the card in IncomeExample: SVG ring, lines, range input 1..60 orders/month (default 10), monthly estimate.
- Unit tests for each UI piece; e2e unchanged routes still pass.

### Task 5: Ship — full suites, build, apply 0049 live, verify, push both remotes, Vercel READY.
