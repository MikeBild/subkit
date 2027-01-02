import { afterAll, afterEach, expect, spyOn, test } from "bun:test";
import { EngineClient } from "../engine-client.ts";
import { knowledgeSourcesCommand } from "./knowledge-sources.ts";

const PROFILE_ENV = {
  SUBKIT_PROFILE: undefined,
  SUBKIT_ENGINE_URL: "https://engine.example.test",
  SUBKIT_API_KEY: "fixture",
  SUBKIT_TENANT: "tenant",
} as const;
const saved = Object.fromEntries(Object.keys(PROFILE_ENV).map((key) => [key, process.env[key]]));
const apply = (env: Record<string, string | undefined>) => {
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
};
apply(PROFILE_ENV);

const list = spyOn(EngineClient.prototype, "listKnowledgeSources").mockResolvedValue({
  items: [],
  total: 0,
  sections_total: 0,
});
const stdout = spyOn(process.stdout, "write").mockImplementation(() => true);
afterEach(() => list.mockClear());
afterAll(() => {
  list.mockRestore();
  stdout.mockRestore();
  apply(saved);
});

async function run(args: Record<string, unknown>) {
  const commands = (await (typeof knowledgeSourcesCommand.subCommands === "function"
    ? knowledgeSourcesCommand.subCommands()
    : knowledgeSourcesCommand.subCommands)) as Record<
    string,
    { run(context: { args: Record<string, unknown> }): Promise<unknown> }
  >;
  await commands.list!.run({ args: { limit: "20", json: true, ...args } });
}

test("bug #1853: knowledge-sources list --search asks the engine for the name", async () => {
  await run({ search: "Needle handbook" });
  expect(list).toHaveBeenCalledWith({ limit: 20, q: "Needle handbook" });
});

test("knowledge-sources list without --search stays unfiltered", async () => {
  await run({});
  expect(list).toHaveBeenCalledWith({ limit: 20 });
});
