import { expect, test } from "bun:test";
import rawCatalog from "../journeys/catalog.json";
import { parseCatalog } from "./core/catalog.ts";
import { selectedCases } from "./core/plan.ts";

const catalog = parseCatalog(rawCatalog);
const ids = [
  "cli-concurrent-file-replacements-retain-three-readable-versions",
  "cli-correct-invalid-upload-owner-before-transmitting-file",
  "cli-deliver-export-with-declared-media-type",
];
test("AC-4: each requested journey is selected independently", () => {
  for (const id of ids) {
    const journey = catalog.journeys.find((j) => j.id === id)!;
    expect(
      selectedCases(
        catalog,
        journey.suite ?? "",
        {
          kind: "main",
          tag: "v14.12.2-main.123456789abc",
          version: "14.12.2",
          commit: "123456789abc".padEnd(40, "0"),
          engineImage: "local",
          artifactSha256: "a".repeat(64),
          assetDigests: {},
          assetsDir: "/synthetic/subject",
        },
        [id],
      ),
    ).toEqual([id]);
  }
});
const moduleUrl = new URL("../cli/concurrent-files/case.mjs", import.meta.url);
for (const fault of [undefined, "lost", "duplicate", "current", "exit", "id"])
  test(`AC-1: concurrent versions ${fault ?? "retained"}`, async () => {
    const { concurrentCase } = await import(moduleUrl.href);
    const { readContent } = await import(
      new URL("../cli/concurrent-files/content.mjs", import.meta.url).href
    );
    let started = 0;
    const ports = {
      cli: async (args: string[]) => {
        if (args[1] === "upload") return { exit: 0, stdout: '{"id":"file"}' };
        started++;
        await new Promise((resolve) => setTimeout(resolve, 5));
        expect(started).toBe(2);
        return {
          exit: fault === "exit" ? 1 : 0,
          stdout: JSON.stringify({ id: fault === "id" ? "other" : "file" }),
        };
      },
      versions: async () =>
        (fault === "lost" ? [2, 1] : [3, 2, 1]).map((version) => ({
          version,
          current: version === 3,
        })),
      read: async (_id: string, version?: number) =>
        readContent(
          new Response(
            version === 1
              ? "original"
              : version === 2
                ? "alpha"
                : fault === "duplicate"
                  ? "alpha"
                  : version === undefined && fault === "current"
                    ? "original"
                    : "bravo",
          ),
        ),
    };
    const action = concurrentCase(ports, {}, ["original", "alpha", "bravo"]);
    if (fault) await expect(action).rejects.toThrow();
    else await action;
  });

test("AC-4: unavailable Compose produces a blocked receipt and exit 77", async () => {
  const { mkdtemp, writeFile, readFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "qa13-"));
  try {
    await writeFile(join(dir, "docker"), "#!/bin/sh\nexit 1\n", { mode: 0o700 });
    const child = Bun.spawn(["bash", "qa/cli/concurrent-files/run.sh", join(dir, "out")], {
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(await child.exited).toBe(77);
    const receipt = JSON.parse(await readFile(join(dir, "out/spec-results.json"), "utf8"));
    expect(
      receipt.cases.map((row: { id: string; status: string }) => [row.id, row.status]),
    ).toEqual([[ids[0], "blocked"]]);
    expect(
      JSON.parse(await readFile(join(dir, "out/teardown.json"), "utf8")).database_started,
    ).toBe(false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

for (const reversed of [false, true]) {
  for (const bomAt of [undefined, 1, 2, 3, 0]) {
    test(`AC-1: HTTP bytes order=${reversed} BOM=${bomAt ?? "none"}`, async () => {
      const { concurrentCase } = await import(moduleUrl.href);
      const { readContent } = await import(
        new URL("../cli/concurrent-files/content.mjs", import.meta.url).href
      );
      const sources = [
        "Original warehouse file\n",
        "Change from warehouse Álpha\n",
        "Change from warehouse 東京\n",
      ];
      const ordered = reversed ? [sources[0], sources[2], sources[1]] : sources;
      const ports = {
        cli: async () => ({ exit: 0, stdout: '{"id":"file"}' }),
        versions: async () => [3, 2, 1].map((version) => ({ version, current: version === 3 })),
        read: async (_id: string, version?: number) => {
          const source = ordered[(version ?? 3) - 1]!;
          const body = Buffer.concat([
            (version ?? 0) === bomAt ? Buffer.from([0xef, 0xbb, 0xbf]) : Buffer.alloc(0),
            Buffer.from(source),
          ]);
          // Establish that text equality cannot detect this corruption.
          expect(await new Response(body).text()).toBe(source);
          return readContent(new Response(body));
        },
      };
      const observed = {};
      const action = concurrentCase(ports, observed, sources);
      if (bomAt === undefined) await action;
      else await expect(action).rejects.toThrow();
    });
  }
}
