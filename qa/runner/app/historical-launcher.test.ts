import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import rawCatalog from "../../journeys/catalog.json";
import { executeSuite } from "../adapters/suite.ts";
import { parseCatalog } from "../core/catalog.ts";

// A tiny launcher receives the same reservation arguments as the signed browser launcher.
test("selected historical cases reach a launcher reservation without sibling cases", async () => {
  const workDir = await mkdtemp(join(tmpdir(), "historical-launcher-"));
  try {
    const catalog = parseCatalog(rawCatalog);
    const name = "launcher-cockpit-skills-inventory-b";
    const only = [
      "cockpit-skills-inventory-column-toggle-b",
      "cockpit-skills-inventory-name-sort-b",
    ];
    const result = await executeSuite(
      name,
      {
        ...catalog.suites[name]!,
        requiredFiles: [],
        cleanupReceipt: false,
        command: [
          "bun",
          "-e",
          'const [out,reservation] = process.argv.slice(1); const selected = await Bun.file(reservation).json(); await Bun.write(out+"/result.json", JSON.stringify({cases:selected.selectedCases.map(id=>({id,status:"passed"}))}));',
        ],
      },
      {
        root: process.cwd(),
        journeys: catalog.journeys.filter((journey) => journey.suite === name),
        workDir,
        only,
        ports: [20000, 20001, 20002],
        subjectEnv: {},
        subject: {
          kind: "release",
          tag: "v14.9.2",
          version: "14.9.2",
          commit: "8f1eaa8d8caf7671ab16fe754e8074979c65807a",
          engineImage: "signed-image",
          artifactSha256: "a".repeat(64),
          assetDigests: {},
        },
      },
    );
    expect(result.run.exitCode).toBe(0);
    expect(result.run.receipt).toEqual({ cases: only.map((id) => ({ id, status: "passed" })) });
    const reservation = JSON.parse(
      await readFile(join(result.evidenceDir, "reservation.json"), "utf8"),
    );
    expect(reservation.release).toEqual({
      tag: "v14.9.2",
      commit: "8f1eaa8d8caf7671ab16fe754e8074979c65807a",
    });
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
});
