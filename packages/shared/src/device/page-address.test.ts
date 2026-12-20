import { expect, test } from "bun:test";
import { pageAddress } from "./page-address.ts";

test.each([
  ["https://shop.example/dp/1?color=red", "https://shop.example/dp/1?color=red"],
  ["https://shop.example/cb?code=abc&state=x&lang=en", "https://shop.example/cb?lang=en"],
  ["https://shop.example/cb#access_token=abc", "https://shop.example/cb"],
  ["https://me:secret@shop.example/", "https://shop.example/"],
  ["https://shop.example/?SAMLResponse=abc&resetToken=1&sid=2", "https://shop.example/"],
  [`https://shop.example/?q=${"a".repeat(65)}`, "https://shop.example/"],
  ["about:blank", "about:blank"],
  ["not a url", "not a url"],
])("the address %s is told as %s", (url, told) => {
  expect(pageAddress(url)).toBe(told);
});

test("no address stays no address", () => {
  expect(pageAddress(null)).toBeNull();
});
