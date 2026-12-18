import { expect, test } from "bun:test";
import { chmod, copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

for (const [script, fault, want] of [
  ["upload-owner-recovery.py", "none", "passed"],
  ["upload-owner-recovery.py", "premature", "failed"],
  ["upload-owner-recovery.py", "rejected", "failed"],
  ["upload-owner-recovery.py", "malformed", "failed"],
  ["streamed-file-delivery.py", "none", "passed"],
  ["streamed-file-delivery.py", "mime", "failed"],
  ["streamed-file-delivery.py", "bytes", "failed"],
  ["streamed-file-delivery.py", "registration", "failed"],
  ["streamed-file-delivery.py", "masked-registration", "failed"],
  ["streamed-file-delivery.py", "unrelated-only", "failed"],
  ["streamed-file-delivery.py", "no-finalize", "failed"],
  ["streamed-file-delivery.py", "size", "failed"],
  ["streamed-file-delivery.py", "digest", "failed"],
  ["streamed-file-delivery.py", "extra-registration", "passed"],
  ["streamed-file-delivery.py", "force", "passed"],
] as const)
  test(`AC-2/3: actual receiver catches ${script} ${fault}`, async () => {
    const dir = await mkdtemp(join(tmpdir(), "qa13-receiver-"));
    try {
      const binary = join(dir, "client.py");
      await copyFile("qa/runner/fixtures/qa13/client.py", binary);
      await chmod(binary, 0o700);
      await writeFile(join(dir, "fault"), fault);
      const child = Bun.spawn(
        [
          "python3",
          "-c",
          `import importlib.util,json,sys
spec=importlib.util.spec_from_file_location('receiver','qa/cli/'+sys.argv[1])
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
r=m.trial(sys.argv[2]) if sys.argv[1].startswith('upload') else m.trial(sys.argv[2],m.FORCE if sys.argv[3]=='force' else m.MIME)
print(json.dumps(r))`,
          script,
          binary,
          fault,
        ],
        { stdout: "pipe", stderr: "pipe" },
      );
      const observation = JSON.parse(await new Response(child.stdout).text());
      expect(await child.exited).toBe(0);
      expect(observation.status).toBe(want);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
