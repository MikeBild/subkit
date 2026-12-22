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
  ).toEqual(["passed", "inconclusive", "inconclusive", "failed", "inconclusive"]);
});
