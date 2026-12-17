import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Run the launcher's actual clean environment with printenv in place of the
// engine. No Docker services or network are needed for this boundary.
function fixture(name: string, suite = "") {
  const script = readFileSync(new URL(`../${name}/run.sh`, import.meta.url), "utf8");
  const engine = script.match(/env -i TZ=[\s\S]*?\s+"\$binary"(?= >)/)?.[0];
  if (!engine) throw new Error("Missing isolated engine command");
  const select = suite
    ? [
        script.match(/case "\$\{2:-round-budget\}" in[\s\S]*?\nesac/)?.[0],
        script.match(/llm_provider=openai[\s\S]*?(?=\nprovider=)/)?.[0],
      ].join("\n")
    : "";
  const result = execFileSync("bash", ["-ec", `${select}\n${engine}`, "fixture", "output", suite], {
    env: { PATH: process.env.PATH, binary: "printenv", SUBKIT_ALLOW_MOCK: "ambient" },
    encoding: "utf8",
  });
  return result.trim().split("\n");
}

for (const name of [
  "airtable",
  "business-data",
  "exploratory/intake-attachments",
  "exploratory/published-run-results",
  "finance",
  "intercom",
  "notion",
  "twilio",
  "exploratory/operator-caller-turn-conflict",
  "exploratory/operator-replay-after-crash",
]) {
  test(`${name} opts the isolated production engine into synthetic bootstrap`, () => {
    const env = fixture(name);
    if (name.startsWith("exploratory/")) expect(env).toContain("ENGINE_LISTEN_HOST=127.0.0.1");
    expect(env).toContain("NODE_ENV=production");
    expect(env).toContain("LLM_PROVIDER=mock");
    expect(env).toContain("SUBKIT_ALLOW_MOCK=1");
  });
}

test("quiet hours explicitly enables its isolated mock bootstrap", () => {
  const env = fixture("quiet-hours");
  expect(env).toContain("ENGINE_LISTEN_HOST=127.0.0.1");
  expect(env).toContain("NODE_ENV=production");
  expect(env).toContain("LLM_PROVIDER=mock");
  expect(env).toContain("SUBKIT_ALLOW_MOCK=1");
});

for (const suite of [
  "catalog-discovery",
  "workflow-authoring",
  "source-pagination",
  "workflow-history",
  "round-budget",
  "knowledge-search",
]) {
  test(`shared launcher scopes synthetic bootstrap for ${suite}`, () => {
    const env = fixture("task-budget", suite);
    expect(env).toContain("NODE_ENV=production");
    expect(env).toContain(
      suite === "knowledge-search" ? "LLM_PROVIDER=mock" : "LLM_PROVIDER=openai",
    );
    expect(env).toContain("ENGINE_LISTEN_HOST=127.0.0.1");
    const enabled = [
      "catalog-discovery",
      "workflow-authoring",
      "source-pagination",
      "workflow-history",
    ].includes(suite);
    expect(env.filter((line) => line.startsWith("SUBKIT_ALLOW_MOCK="))).toEqual(
      enabled ? ["SUBKIT_ALLOW_MOCK=1"] : [],
    );
  });
}
