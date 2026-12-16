import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";

for (const [trial, status] of [
  [{ status: "passed", calls: [{ exit: 0 }] }, "passed"],
  [{ status: "failed", receipt_before_correction: 1 }, "failed"],
  [{ status: "inconclusive", control_passed: false }, "failed"],
  [{ status: "inconclusive", blocker: "FileNotFoundError" }, "blocked"],
])
  test(`AC-2/3: receiver observations become ${status}: ${JSON.stringify(trial)}`, () => {
    const p = spawnSync(
      "python3",
      [
        "-c",
        `import importlib.util,json
spec=importlib.util.spec_from_file_location('adapter','qa/cli/upload-receipts.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
print(json.dumps(m.receipt('case','criterion',json.loads(${JSON.stringify(JSON.stringify(trial))}))))`,
      ],
      { encoding: "utf8" },
    );
    expect(p.status).toBe(0);
    const result = JSON.parse(p.stdout);
    expect(result.status).toBe(status);
    expect(result.observed).toEqual(trial);
    if (status === "failed") expect(result.actual).toBeTruthy();
  });
