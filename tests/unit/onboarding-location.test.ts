import { expect, test } from "vitest";
import { parseLocation } from "@/lib/onboarding/location";

test.each([
  ["24.7136, 46.6753", { lat: 24.7136, lng: 46.6753 }],
  ["٢٤٫٧١٣٦، ٤٦٫٦٧٥٣", { lat: 24.7136, lng: 46.6753 }],
  ["https://www.google.com/maps/place/x/@21.4858,39.1925,15z", { lat: 21.4858, lng: 39.1925 }],
  ["https://maps.google.com/?q=26.42,50.08", { lat: 26.42, lng: 50.08 }],
  ["https://www.google.com/maps/search/?api=1&query=21.2703%2C40.4158", { lat: 21.2703, lng: 40.4158 }],
])("%j", (input, expected) => {
  expect(parseLocation(input)).toEqual(expected);
});

test.each(["91,10", "10,181", "hello", "", "https://evil.test/@x,y"])("rejects %j", (input) => {
  expect(parseLocation(input)).toBeNull();
});
