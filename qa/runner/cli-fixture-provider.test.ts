import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("AC-1/AC-2: production fixture explicitly enables its synthetic provider", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cli-provider-"));
  const run = async (args: string[]) => {
    const child = Bun.spawn(args, { stdout: "pipe", stderr: "pipe" });
    const error = await new Response(child.stderr).text();
    expect(await child.exited, error).toBe(0);
  };
  try {
    const assets: Record<string, string> = {
      "docker-compose.yml": "services: {}\n",
      engine_linux_x64: `#!/bin/bash
printf '%s' "$NODE_ENV:\${SUBKIT_ALLOW_MOCK:-disabled}" > "${dir}/provider"
exec sleep 60
`,
      "subkit-linux-x64": "#!/bin/bash\necho 1.0.0\n",
    };
    for (const [name, content] of Object.entries(assets)) await writeFile(join(dir, name), content);
    await writeFile(
      join(dir, "SHA256SUMS"),
      Object.entries(assets)
        .map(
          ([name, content]) => `${createHash("sha256").update(content).digest("hex")}  ${name}\n`,
        )
        .join(""),
    );
    await run(["openssl", "genpkey", "-algorithm", "ED25519", "-out", join(dir, "key")]);
    await run(["openssl", "pkey", "-in", join(dir, "key"), "-pubout", "-out", join(dir, "public")]);
    await run([
      "openssl",
      "pkeyutl",
      "-sign",
      "-inkey",
      join(dir, "key"),
      "-rawin",
      "-in",
      join(dir, "SHA256SUMS"),
      "-out",
      join(dir, "SHA256SUMS.sig"),
    ]);
    const release = JSON.stringify({
      tag: "v1.0.0-main.aaaaaaaaaaaa",
      version: "1.0.0",
      product_commit: "a".repeat(40),
    });
    await writeFile(join(dir, "release.json"), release);
    // Only the external services and journey are replaced; the real launcher
    // verifies signatures, installs assets and starts its clean production env.
    for (const [name, content] of Object.entries({
      docker: "#!/bin/bash\nexit 0\n",
      curl: `#!/bin/bash\nfor i in {1..100}; do test -f '${dir}/provider' && exit 0; sleep .01; done; exit 1\n`,
      node: "#!/bin/bash\nexit 0\n",
    }))
      await writeFile(join(dir, name), content, { mode: 0o700 });
    const child = Bun.spawn(
      ["bash", "qa/exploratory/installed-cockpit-positive/run.sh", join(dir, "evidence")],
      {
        env: {
          ...process.env,
          PATH: `${dir}:${process.env.PATH}`,
          GITHUB_ACTIONS: "false",
          QA_RELEASE: release,
          QA_RELEASE_TAG: "v1.0.0-main.aaaaaaaaaaaa",
          QA_CANDIDATE_RELEASE_CACHE: dir,
          QA_FIRST_ENGINE_CACHE: join(dir, "engine_linux_x64"),
          QA_FIRST_CLI_CACHE: join(dir, "subkit-linux-x64"),
          QA_RELEASE_PUBLIC_KEY: join(dir, "public"),
          QA_FIRST_ENGINE_CONFIG: "",
          QA_COCKPIT_RESTART_SETUP: "",
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const error = await new Response(child.stderr).text();
    expect(await child.exited, error).toBe(0);
    expect(await readFile(join(dir, "provider"), "utf8")).toBe("production:1");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
