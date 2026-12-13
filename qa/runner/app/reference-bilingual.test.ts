import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const journey = "http-reference-bilingual-bundle-preserves-translated-chapter";

for (const scenario of [
  {
    name: "main tag differs from package version (#1023)",
    tag: "v14.8.0-main.72648a09174f",
    header: "14.8.0",
    translated: true,
    want: "passed",
  },
  { name: "published release", tag: "v14.8.0", header: "14.8.0", translated: true, want: "passed" },
  {
    name: "wrong header",
    tag: "v14.8.0-main.72648a09174f",
    header: "14.7.0",
    translated: true,
    want: "failed",
  },
  { name: "missing header", tag: "v14.8.0", header: null, translated: true, want: "failed" },
  {
    name: "untranslated chapter",
    tag: "v14.8.0",
    header: "14.8.0",
    translated: false,
    want: "failed",
  },
]) {
  test(`bilingual reference: ${scenario.name}`, async () => {
    const directory = await mkdtemp(join(tmpdir(), "reference-bilingual-"));
    const en = { title: "Operate the desktop sign-in", body: "Sign in", headings: ["Sign in"] };
    const de = { title: "Desktop-Anmeldung betreiben", body: "Anmelden", headings: ["Anmelden"] };
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        if (new URL(request.url).pathname !== "/docs.json") {
          return new Response("Not found", { status: 404 });
        }
        return Response.json(
          {
            locales: ["en", "de"],
            pages: [
              { slug: "desktop-sign-in", locales: { en, de: scenario.translated ? de : en } },
            ],
          },
          { headers: scenario.header === null ? {} : { "x-subkit-docs-version": scenario.header } },
        );
      },
    });
    try {
      await writeFile(
        join(directory, "release.json"),
        JSON.stringify({
          tag: scenario.tag,
          version: "14.8.0",
          product_commit: "72648a09174f8a8919bc729a427e79f8619fca5a",
        }),
      );
      const process = Bun.spawn(["node", "qa/exploratory/engine-http-reference-b/journey.mjs"], {
        env: {
          ...globalThis.process.env,
          QA_RESULTS: directory,
          QA_BASE: `http://127.0.0.1:${server.port}`,
        },
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(await process.exited).toBe(0);
      const report = JSON.parse(await readFile(join(directory, "attempt.json"), "utf8"));
      const result = report.attempts.find((row: { id: string }) => row.id === journey);
      expect(result.status).toBe(scenario.want);
    } finally {
      server.stop(true);
      await rm(directory, { recursive: true, force: true });
    }
  });
}
