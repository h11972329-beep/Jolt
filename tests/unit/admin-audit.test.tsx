import { render, screen } from "@testing-library/react";
import { auditDiff, ENTITY_LABEL } from "@/lib/admin/audit";
import { AuditList, type AuditRow } from "@/components/admin/audit-list";

test("an update lists only the fields that changed, ignoring updated_at", () => {
  expect(auditDiff("UPDATE", { status: "draft", name: "س", updated_at: 1 }, { status: "active", name: "س", updated_at: 2 }))
    .toEqual([{ key: "status", from: "draft", to: "active" }]);
});

test("insert and delete fill the missing side with null", () => {
  expect(auditDiff("INSERT", null, { key: "stay_bookings", enabled: true, description: null }))
    .toEqual([{ key: "key", from: null, to: "stay_bookings" }, { key: "enabled", from: null, to: true }]);
  expect(auditDiff("DELETE", { id: "x", enabled: false }, null))
    .toEqual([{ key: "id", from: "x", to: null }, { key: "enabled", from: false, to: null }]);
});

test("nested values are compared by value", () => {
  expect(auditDiff("UPDATE", { meta: { a: [1, 2] }, x: 1 }, { meta: { a: [1, 2] }, x: 1 })).toEqual([]);
  expect(auditDiff("UPDATE", { meta: { a: [1, 2] } }, { meta: { a: [1, 3] } })).toEqual([{ key: "meta", from: { a: [1, 2] }, to: { a: [1, 3] } }]);
});

test("the list names the system for a missing actor and shows before ← after", () => {
  const row: AuditRow = { id: 1, actorName: null, action: "UPDATE", entity: "feature_flags", entityId: "stay_bookings",
    createdAt: "2026-12-10T09:00:00Z", changes: [{ key: "enabled", from: false, to: true }] };
  render(<AuditList rows={[row]} />);
  expect(screen.getByText("النظام")).toBeInTheDocument();
  expect(screen.getByText(ENTITY_LABEL.feature_flags)).toBeInTheDocument();
  expect(screen.getByText("enabled").closest("li")).toHaveTextContent("false ← true");
});
