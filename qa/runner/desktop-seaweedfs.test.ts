import { expect, test } from "bun:test";

test("bug #1578: bundled SeaweedFS socket folder fits the Unix socket path limit and its failure is classified", () => {
  const result = Bun.spawnSync(
    ["python3", "-m", "unittest", "qa/desktop/seaweedfs_socket_path_test.py"],
    {
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  expect(result.stderr.toString()).toContain("OK");
  expect(result.exitCode).toBe(0);
});
