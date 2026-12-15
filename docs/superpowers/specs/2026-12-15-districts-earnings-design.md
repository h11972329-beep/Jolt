# Provider districts and the earnings visual — short design

Approved by the user on 2026-12-15 («موافق ابدأ»).

## Intent
Service providers price delivery and arrival time by district inside a city, not only by city; and the home page's
commission-split example becomes a professional earnings visual.

## Approaches
- Districts: (a) admin-managed district list per city (picked); (b) providers type district names freely — rejected,
  the same district would be spelled many ways and could not be matched to a chalet.
- Earnings visual: (a) ring of the owner's share plus a monthly-orders slider (picked); (b) a static bar — the current one.

## Decisions
1. Jolt admin manages districts per city on /admin/cities/[id]: add, rename, switch off. Never deleted.
2. The owner picks the chalet's district (optional) in the chalet details form, filtered by the chosen city.
   The database refuses a district from another city or a switched-off one (DISTRICT_INVALID).
3. A provider may give, for each district of a city it covers, its own delivery fee and arrival time. Blank = the
   city's values. Nothing changes for providers or chalets that set no district.
4. Owners and guests see the district's fee and time when the chalet's district has one (services_for_property,
   guest_services, order_context). Switched-off districts fall back to the city values.
5. Earnings card: an SVG ring of the owner's share, the price / provider / owner lines, and a slider for orders per
   month with the monthly estimate. Still labelled «مثال توضيحي — النسب يحددها Jolt».

## Non-goals
No change to src/lib/orders/ or src/components/orders/; no new payment or commission behaviour.
