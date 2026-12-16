import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

function run(script: string) {
  const child = Bun.spawnSync(["bash", "-ec", script], {
    env: { PATH: process.env.PATH, SUBKIT_ALLOW_MOCK: "0" },
  });
  expect(child.exitCode, child.stderr.toString()).toBe(0);
  return child.stdout.toString().trim();
}

test("only settings persistence enables mock during Compose up", () => {
  const source = readFileSync("qa/cloud/operator-managed.sh", "utf8");
  const end = source.indexOf("  local expected actual");
  const start = source.slice(
    source.lastIndexOf(
      "  fi\n",
      source.indexOf('compose "$label" up -d --wait --wait-timeout 240'),
    ) + 5,
    end,
  );
  for (const suite of ["engine-settings-persistence", "cli-profile-workspaces"]) {
    expect(
      run(`suite=${suite}; label=a
compose(){ echo "$SUBKIT_ALLOW_MOCK $*"; }
${start}
echo "$SUBKIT_ALLOW_MOCK"`),
    ).toBe(
      `${suite === "engine-settings-persistence" ? "1" : "0"} a up -d --wait --wait-timeout 240\n0`,
    );
  }
});

test("monthly spend enables only its mock provider inside the clean engine environment", () => {
  const source = readFileSync("qa/exploratory/monthly-spend/run.sh", "utf8");
  const end = source.indexOf('"$binary" >engine.private.log');
  const start = source.slice(
    source.indexOf("\nfi\n", source.indexOf("  model_provider=openai")) + 4,
    end,
  );
  for (const provider of ["mock", "openai"]) {
    const url = provider === "openai" ? "http://127.0.0.1:39123/v1" : "";
    const result = run(`model_url=${url}\nmodel_provider=${provider}\n${start}printenv`).split(
      "\n",
    );
    expect(result.filter((line) => line.startsWith("OPENAI_BASE_URL="))).toEqual(
      provider === "openai" ? [`OPENAI_BASE_URL=${url}`] : [],
    );
    expect(result).toContain(`LLM_PROVIDER=${provider}`);
    expect(result.filter((line) => line.startsWith("SUBKIT_ALLOW_MOCK="))).toEqual(
      provider === "mock" ? ["SUBKIT_ALLOW_MOCK=1"] : [],
    );
  }
});
