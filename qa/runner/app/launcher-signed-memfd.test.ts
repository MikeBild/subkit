import { expect, test } from "bun:test";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const digest = (data: string) => createHash("sha256").update(data).digest("hex");

for (const fixture of ["valid", "bad-engine", "bad-compose", "bad-signature"]) {
  test(`staged Engine checks signed assets before starting Postgres: ${fixture}`, async () => {
    const dir = await mkdtemp(join(tmpdir(), "signed-stage-"));
    try {
      const assets = join(dir, "assets");
      const results = join(dir, "results");
      await mkdir(assets);
      await mkdir(results);
      const binary = join(dir, "staged-engine");
      await writeFile(binary, fixture === "bad-engine" ? "changed" : "engine", { mode: 0o500 });
      const compose = "services: {}\n";
      const manifest = `${digest("engine")}  engine_linux_x64\n${digest(compose)}  docker-compose.yml\n`;
      const { publicKey, privateKey } = generateKeyPairSync("ed25519");
      const signature = sign(null, Buffer.from(manifest), privateKey);
      if (fixture === "bad-signature") signature[0] = (signature[0] ?? 0) ^ 1;
      await writeFile(join(dir, "key.pem"), publicKey.export({ type: "spki", format: "pem" }));
      await writeFile(join(assets, "SHA256SUMS"), manifest);
      await writeFile(join(assets, "SHA256SUMS.sig"), signature);
      await writeFile(
        join(assets, "docker-compose.yml"),
        fixture === "bad-compose" ? "changed" : compose,
      );
      await writeFile(
        join(dir, "reservation.json"),
        JSON.stringify({ release: { tag: "v13.0.2" } }),
      );
      const command = [
        "bash",
        "-ec",
        `
        source qa/lib/launcher.sh
        QA_LAUNCHER_PROJECT=test QA_LAUNCHER_COMPOSE=()
        qa_database_up() {
          [[ "$binary" == "$QA_ENGINE_MEMFD" ]]
          touch "$QA_RESULTS/database-start"
          exit 0
        }
        qa_launcher_start_engine --signed-memfd
      `,
      ];
      if (process.platform === "linux") {
        // Match stage.py: the parent keeps the anonymous executable open through launch.
        command.unshift(
          "python3",
          "-c",
          `
import os, subprocess, sys
from pathlib import Path
fd = os.memfd_create("qa-test-engine")
os.write(fd, Path(os.environ["QA_ENGINE_MEMFD"]).read_bytes())
os.fchmod(fd, 0o500)
os.environ["QA_ENGINE_MEMFD"] = f"/proc/{os.getpid()}/fd/{fd}"
result = subprocess.run(sys.argv[1:])
assert os.fstat(fd).st_mode & 0o777 == 0o500
sys.exit(result.returncode)
`,
        );
      }
      const child = Bun.spawn(command, {
        env: {
          ...process.env,
          QA_SIGNED_ASSETS: assets,
          QA_ENGINE_MEMFD: binary,
          QA_LAUNCHER_RESERVATION: join(dir, "reservation.json"),
          QA_RELEASE_PUBLIC_KEY: join(dir, "key.pem"),
          QA_RUNTIME: dir,
          QA_RESULTS: results,
          QA_PIN_ENGINE_IMAGE: "example.test/engine:13.0.2",
        },
        stdout: "pipe",
        stderr: "pipe",
      });
      expect((await child.exited) === 0).toBe(fixture === "valid");
      expect(await Bun.file(join(results, "database-start")).exists()).toBe(fixture === "valid");
      expect((await stat(binary)).mode & 0o777).toBe(0o500);
      expect(await Bun.file(join(dir, "engine_linux_x64")).exists()).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}
