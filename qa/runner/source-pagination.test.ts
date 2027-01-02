import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";

test("source search requires both fresh sessions to find the independently confirmed source", () => {
  const script = `
from remaining_receipts import observed

def attempt(count, visible, warnings):
    return dict(server_total=count, direct_page_2000={"names":["BoundarySource2001"] if count > 2000 else []},
        searches={"BoundarySource2000":{"visible":True},"BoundarySource2001":{"visible":visible}},
        pagination_controls=[], partial_result_messages=warnings)

boundary = attempt(2000,False,[])
hit = attempt(2001,True,[])
partial = attempt(2001,False,["Showing the first 2,000 of 2,001."])
silent = attempt(2001,False,[])
missing = dict(hit, direct_page_2000={"names":[]})
for a,b in [(hit,hit),(hit,partial),(partial,partial),(silent,silent),(hit,missing)]:
    print(observed("source-pagination", {"attempts":[boundary,a,b]})[0]["status"])
`;
  expect(
    execFileSync("python3", ["-B", "-c", script], { cwd: "qa/cloud", encoding: "utf8" })
      .trim()
      .split("\n"),
  ).toEqual(["passed", "inconclusive", "failed", "failed", "inconclusive"]);
});

test("bug #1799: a search of the source list reports its own matches, not every source", async () => {
  const { sourceRequest } = await import(
    new URL("../exploratory/knowledge-pagination-requests.mjs", import.meta.url).href
  );
  const answer = (query: string, total: number, items: number) => ({
    url: `http://127.0.0.1/v1/knowledge-sources?limit=100&offset=0${query}`,
    status: 200,
    data: { total, items: Array(items).fill({}) },
  });
  expect(sourceRequest(answer("&q=BoundarySource2001", 1, 1), 2001)).toMatchObject({
    total: 1,
    items: 1,
    search_terms: ["q"],
  });
  expect(sourceRequest(answer("", 2001, 100), 2001)).toMatchObject({
    total: 2001,
    search_terms: [],
  });
  expect(() => sourceRequest(answer("", 2000, 100), 2001)).toThrow();
  expect(() => sourceRequest(answer("&q=BoundarySource2001", 2002, 100), 2001)).toThrow();
});
