import { expect, test } from "bun:test";
import { FactList, FactListSkeleton } from "./fact-list";
import { render } from "./test-utils";

const facts = [
  { label: "A", value: "1" },
  { label: "B", value: "2" },
  { label: "C", value: "3" },
];

test("a loading fact list keeps the bordered box with one row per fact", () => {
  const loaded = render(<FactList items={facts} />);
  const loading = render(<FactList items={facts} loading />);
  expect(loaded).toContain('data-shape="box"');
  expect(loading).toContain('data-shape="box"');
  expect(loading).toContain("@container/facts overflow-hidden rounded-lg border text-sm");
  expect(loading.split("border-t px-3.5 py-2.5").length - 1).toBe(3);
  expect(loading).not.toContain("<dl");
});

test("stacked and single facts load in their own shape", () => {
  expect(render(<FactListSkeleton rows={2} layout="stacked" />)).toContain('data-shape="stacked"');
  expect(render(<FactListSkeleton rows={1} />)).toContain('data-shape="line"');
});
