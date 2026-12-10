import { userSearchFilter } from "@/lib/admin/search";

test("a full email address survives, quoted for PostgREST", () => {
  expect(userSearchFilter("ahmed@gmail.com")).toBe('full_name.ilike."*ahmed@gmail.com*",email.ilike."*ahmed@gmail.com*",phone.ilike."*ahmed@gmail.com*"');
});

test("characters that break the filter grammar are removed", () => {
  expect(userSearchFilter('a,b)(c"\\%_*d')).toContain('email.ilike."*a b c d*"');
});

test("Arabic digits become Latin and an empty search gives no filter", () => {
  expect(userSearchFilter("٠٥٥٥")).toContain('phone.ilike."*0555*"');
  expect(userSearchFilter("   ")).toBeNull();
});
