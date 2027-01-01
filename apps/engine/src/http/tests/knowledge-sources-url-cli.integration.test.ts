import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { createHttpTestServer, type HttpTestServer } from "./setup.ts";

const ROOT = resolve(import.meta.dir, "../../../../..");
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
const FIRST_TEXT = "<html><body><p>First edition.</p></body></html>";

interface Source {
  id: string;
  name: string;
  description: string | null;
  tags: string[];
  source_type: string;
  source_uri: string;
  scope: string;
  last_refreshed_at: string | null;
  created_at: string;
  updated_at: string;
}

interface CliError {
  error: string;
  code: string;
}

let ctx: HttpTestServer;
let readOnlyKey = "";
let home = "";
let notes = "";
let pageText = FIRST_TEXT;

const page = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    return new URL(request.url).pathname === "/missing"
      ? new Response("gone", { status: 404 })
      : new Response(pageText, { headers: { "content-type": "text/html; charset=utf-8" } });
  },
});

let recordedRequests = 0;
const recorder = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch() {
    recordedRequests++;
    return Response.json({});
  },
});

const pageUrl = (path: string) => new URL(path, page.url).href;

beforeAll(async () => {
  ctx = await createHttpTestServer("kb-url-cli");
  const issued = await engine("/v1/identity/api-keys", {
    owner_kind: "user",
    owner_id: ctx.userId,
    scopes: ["knowledge:read"],
  });
  readOnlyKey = (issued as { plaintext_key: string }).plaintext_key;
  home = await mkdtemp(join(tmpdir(), "subkit-kb-url-cli-"));
  notes = join(home, "notes.md");
  await writeFile(notes, "# Notes\n\nKept in a file.\n");
});

beforeEach(() => {
  pageText = FIRST_TEXT;
  recordedRequests = 0;
});

afterAll(async () => {
  await Promise.all([page.stop(true), recorder.stop(true)]);
  await Promise.all([ctx.cleanup(), rm(home, { recursive: true, force: true })]);
});

async function subkit(args: string[], target: { engineUrl?: string; apiKey?: string } = {}) {
  const child = Bun.spawn(
    [process.execPath, "apps/subkit/src/index.ts", "knowledge-sources", ...args],
    {
      cwd: ROOT,
      env: {
        ...testEnv,
        HOME: home,
        USERPROFILE: home,
        SUBKIT_HOME: home,
        XDG_CONFIG_HOME: home,
        NO_COLOR: "1",
        NO_UPDATE_CHECK: "1",
        SUBKIT_ENGINE_URL: target.engineUrl ?? ctx.baseUrl,
        SUBKIT_API_KEY: target.apiKey ?? ctx.apiKey,
      },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, exitCode };
}

function request(method: string, path: string, body?: unknown, apiKey = ctx.apiKey) {
  return fetch(`${ctx.baseUrl}${path}`, {
    method,
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function engine(path: string, body?: unknown): Promise<unknown> {
  const response = await request(body === undefined ? "GET" : "POST", path, body);
  expect(response.ok).toBe(true);
  return response.json();
}

async function chunkText(id: string): Promise<string> {
  const { items } = (await engine(`/v1/knowledge-sources/${id}/chunks`)) as {
    items: { content: string }[];
  };
  return items.map((item) => item.content).join("\n");
}

async function createFromUrl(path: string): Promise<Source> {
  return (await engine("/v1/knowledge-sources/url", { url: pageUrl(path) })) as Source;
}

describe("subkit knowledge-sources create --url", () => {
  test("AC-1: creates the same source as the HTTP API and prints it", async () => {
    const overHttp = await createFromUrl("/handbook");
    const httpText = await chunkText(overHttp.id);
    expect((await request("DELETE", `/v1/knowledge-sources/${overHttp.id}`)).ok).toBe(true);

    const result = await subkit(["create", "--url", pageUrl("/handbook")]);
    expect(result.exitCode).toBe(0);
    const printed = JSON.parse(result.stdout) as Source;
    expect(printed).toEqual({
      ...overHttp,
      id: expect.any(String),
      created_at: expect.any(String),
      updated_at: expect.any(String),
      last_refreshed_at: expect.any(String),
    });
    expect(printed.source_uri).toBe(pageUrl("/handbook"));
    expect(await chunkText(printed.id)).toBe(httpText);
  });

  test("AC-1: passes the name, the description and the tags on to the engine", async () => {
    const result = await subkit([
      "create",
      "--url",
      pageUrl("/returns"),
      "--name",
      "Returns",
      "--description",
      "How returns work",
      "--tags",
      "policy, shop",
    ]);
    expect(result.exitCode).toBe(0);
    const { id } = JSON.parse(result.stdout) as Source;
    const stored = (await engine(`/v1/knowledge-sources/${id}`)) as Source;
    expect(stored).toMatchObject({ name: "Returns", description: "How returns work" });
    expect(stored.tags).toEqual(expect.arrayContaining(["policy", "shop"]));
  });

  test.each([
    ["both", () => ["--file", notes, "--url", pageUrl("/handbook")]],
    ["neither", () => ["--name", "Nothing"]],
  ])("AC-4: %s of --file and --url is refused before any request", async (_case, options) => {
    const result = await subkit(["create", ...options()], { engineUrl: recorder.url.origin });
    expect(result.exitCode).not.toBe(0);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("--file");
    expect(result.stderr).toContain("--url");
    expect(recordedRequests).toBe(0);
  });

  test("create --file still uploads the file", async () => {
    const result = await subkit(["create", "--file", notes, "--json"]);
    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    const printed = JSON.parse(result.stdout) as Source;
    expect(printed).toMatchObject({ name: "notes.md", source_type: "file_upload" });
    expect(await chunkText(printed.id)).toContain("Kept in a file.");
  });
});

describe("subkit knowledge-sources refresh", () => {
  test("AC-2: reads the address again and prints the updated source", async () => {
    const created = await createFromUrl("/policy");
    pageText = "<html><body><p>Second edition.</p></body></html>";
    const result = await subkit(["refresh", created.id]);
    expect(result.exitCode).toBe(0);
    const printed = JSON.parse(result.stdout) as Source;
    expect(printed).toEqual((await engine(`/v1/knowledge-sources/${created.id}`)) as Source);
    expect(printed.last_refreshed_at).not.toBe(created.last_refreshed_at);
    const text = await chunkText(created.id);
    expect(text).toContain("Second edition.");
    expect(text).not.toContain("First edition.");
  });

  test("an unchanged address succeeds and prints the current source", async () => {
    const created = await createFromUrl("/unchanged");
    const result = await subkit(["refresh", created.id]);
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ id: created.id, name: created.name });
    expect(await chunkText(created.id)).toContain("First edition.");
  });

  test("AC-3: a source from a file is refused with the engine's message", async () => {
    const upload = await subkit(["create", "--file", notes, "--name", "From a file", "--json"]);
    const { id } = JSON.parse(upload.stdout) as Source;
    const result = await subkit(["refresh", id]);
    expect(result.exitCode).not.toBe(0);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("source has no address to read again");
  });
});

describe("both commands", () => {
  test("AC-5: --json writes only JSON to standard output", async () => {
    const created = await subkit(["create", "--url", pageUrl("/json"), "--json"]);
    expect(created).toMatchObject({ exitCode: 0, stderr: "" });
    const { id } = JSON.parse(created.stdout) as Source;
    const refreshed = await subkit(["refresh", id, "--json"]);
    expect(refreshed).toMatchObject({ exitCode: 0, stderr: "" });
    expect(JSON.parse(refreshed.stdout)).toMatchObject({ id });
    const refused = await subkit(["create", "--json"]);
    expect(refused.exitCode).not.toBe(0);
    expect((JSON.parse(refused.stdout) as CliError).error).toContain("--url");
  });

  test("AC-6: an address the engine refuses shows the engine's message", async () => {
    const missing = await subkit(["create", "--url", pageUrl("/missing")]);
    expect(missing.exitCode).not.toBe(0);
    expect(missing.stdout).toBe("");
    expect(missing.stderr).toContain("the address answered 404");
    const scheme = await subkit(["create", "--url", "ftp://files.example.test/a", "--json"]);
    expect(scheme.exitCode).not.toBe(0);
    expect((JSON.parse(scheme.stdout) as CliError).error).toBe(
      "only http and https addresses can be read",
    );
  });

  test.each([
    ["create", ["create", "--url", pageUrl("/denied")], "url", { url: pageUrl("/denied") }],
    ["refresh", ["refresh", UNKNOWN_ID], `${UNKNOWN_ID}/refresh`, undefined],
  ])(
    "AC-6: %s without knowledge:write shows the engine's message",
    async (_case, command, path, body) => {
      const overHttp = await request("POST", `/v1/knowledge-sources/${path}`, body, readOnlyKey);
      expect(overHttp.status).toBe(403);
      const { message } = (await overHttp.json()) as { message: string };
      const result = await subkit(command, { apiKey: readOnlyKey });
      expect(result.exitCode).not.toBe(0);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain(`forbidden: ${message}`);
    },
  );

  test("AC-6: an unknown id shows the engine's message", async () => {
    const result = await subkit(["refresh", UNKNOWN_ID]);
    expect(result.exitCode).not.toBe(0);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("not_found");
  });

  test("AC-7: the help and the CLI reference show both commands", async () => {
    const create = await subkit(["create", "--help"]);
    expect(create).toMatchObject({ exitCode: 0 });
    expect(create.stdout).toContain("--url=<url>");
    expect(create.stdout).toContain("--file=<file>");
    const refresh = await subkit(["refresh", "--help"]);
    expect(refresh).toMatchObject({ exitCode: 0 });
    expect(refresh.stdout).toContain("knowledge-sources refresh");
    const reference = await readFile(
      join(ROOT, "apps/engine/src/knowledge/seeds/subkit-cli.md"),
      "utf8",
    );
    expect(reference).toContain("\nsubkit knowledge-sources create --url https://");
    expect(reference).toContain("\nsubkit knowledge-sources refresh <source-id>");
  });
});
