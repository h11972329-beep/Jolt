import { expect, test } from "vitest";
import { pickProperty } from "@/lib/owner/pick-property";

const list = [{ id: "a" }, { id: "b" }];
test("requested owned property, else the first, else null", () => {
  expect(pickProperty(list, "b")).toEqual({ id: "b" });
  expect(pickProperty(list, "zzz")).toEqual({ id: "a" });
  expect(pickProperty(list, undefined)).toEqual({ id: "a" });
  expect(pickProperty([], "a")).toBeNull();
});
