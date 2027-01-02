import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type GithubClient, githubClient, type IssueRef } from "./adapters/github.ts";
import { IssueLedger, publishFinding } from "./app/publish.ts";
import { errorText } from "./core/playwright-receipt.ts";
import { type Finding, publicProblem } from "./core/publication.ts";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const FAKE_GH = `#!/usr/bin/env bun
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
const store = process.env.FAKE_GH_STORE;
const value = (flag) => args[args.indexOf(flag) + 1];
if (args.includes("--attach") || process.env.FAKE_GH_REFUSE) {
  console.log("failed\\t\\t" + value("--name") + "\\t-\\t" + (process.env.FAKE_GH_REFUSE ?? "attaching files requires write access to the repository"));
  process.exit(1);
}
if (args[2] === "create") {
  copyFileSync(value("--body-file"), store + "/1");
  writeFileSync(store + "/meta", JSON.stringify({ name: value("--name"), type: args.includes("--type") ? value("--type") : "generic" }));
} else if (args[2] === "list") {
  const { name } = JSON.parse(readFileSync(store + "/meta", "utf8"));
  console.log(JSON.stringify([{ number: 1, name, url: "https://github.com/MikeBild/subkit/issues/7/artifacts/1" }]));
} else if (args[2] === "download") {
  process.stdout.write(readFileSync(store + "/1"));
}
`;

let root: string;
const saved = { ...process.env };

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "subkit-failed-evidence-"));
  await mkdir(join(root, "bin"));
  await writeFile(join(root, "bin", "gh"), FAKE_GH);
  await chmod(join(root, "bin", "gh"), 0o755);
  process.env.PATH = `${join(root, "bin")}:${saved.PATH}`;
  process.env.FAKE_GH_STORE = root;
});

afterEach(async () => {
  process.env.PATH = saved.PATH;
  delete process.env.FAKE_GH_STORE;
  delete process.env.FAKE_GH_REFUSE;
  await rm(root, { recursive: true, force: true });
});

const finding: Finding = {
  journey: { id: "a-one", surface: "cockpit", status: "automated", expected: "Shows the card" },
  verdict: {
    id: "a-one",
    status: "failed",
    expected: "Shows the card",
    actual: "No card",
    evidence: [
      "a-one/01-send-failed.png",
      "playwright/x/error-context.md",
      "playwright/x/trace.zip",
    ],
  },
  suite: "chat-first",
  subject: {
    kind: "main",
    commit: "a".repeat(40),
    artifactSha256: "b".repeat(64),
  } as Finding["subject"],
  runUrl: "https://github.com/MikeBild/subkit/actions/runs/42",
  severity: "major",
};

const evidenceDir = async (files: Record<string, string | Uint8Array>): Promise<string> => {
  const dir = join(root, "evidence");
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(dir, path, ".."), { recursive: true });
    await writeFile(join(dir, path), content);
  }
  return dir;
};

const ledgerClient = (existing: IssueRef[] = []) => {
  const bodies: string[] = [];
  const real = githubClient("MikeBild/subkit", root);
  const client = {
    issuesWithLabel: async () => existing,
    createIssue: async (_title: string, body: string) => {
      bodies.push(body);
      return 7;
    },
    editIssueBody: async (_number: number, body: string) => void bodies.push(body),
    comment: async (_number: number, body: string) => void bodies.push(body),
    reopen: async () => {},
    uploadEvidence: real.uploadEvidence,
  } as unknown as GithubClient;
  return { client, bodies };
};

const publish = async (dir: string, existing?: IssueRef[]) => {
  const { client, bodies } = ledgerClient(existing);
  const result = await publishFinding(
    client,
    new IssueLedger(client),
    finding,
    dir,
    join(root, "failed-evidence"),
  );
  return { result, bodies, last: bodies.at(-1)! };
};

describe("the evidence of a failed journey", () => {
  test("a screenshot reaches the issue as a document with the same image", async () => {
    const { result, last } = await publish(await evidenceDir({ "a-one/01-send-failed.png": PNG }));
    expect(result.evidence.failed).toEqual([]);
    expect(JSON.parse(await readFile(join(root, "meta"), "utf8")).type).toBe("embedded_html");
    const document = await readFile(join(root, "1"), "utf8");
    const data = /data:image\/png;base64,([^"]+)"/.exec(document)![1]!;
    expect(new Uint8Array(Buffer.from(data, "base64"))).toEqual(PNG);
    expect(last).toContain(
      "- Screenshot: [open](https://github.com/MikeBild/subkit/issues/7/artifacts/1)",
    );
    expect(last).toContain("gh issue artifact download 7 NUMBER -R MikeBild/subkit -O -");
    expect(publicProblem(last)).toBeNull();
  });

  test("a refused upload names the reason gh prints and never claims that nothing was captured", async () => {
    process.env.FAKE_GH_REFUSE = "body exceeds the size limit";
    const { result, last } = await publish(await evidenceDir({ "a-one/01-send-failed.png": PNG }));
    expect(result.evidence.failed[0]?.reason).toContain("body exceeds the size limit");
    expect(last).toMatch(/- Screenshot: captured, but not attached: .*body exceeds the size limit/);
    expect(last).not.toContain("Screenshot: not captured");
    expect(last).toContain("Runtime log: not captured by this journey");
  });

  test("a journey without a screenshot says so, and the draft claims nothing yet", async () => {
    const { bodies, last } = await publish(await evidenceDir({ "a-one/engine.log": "started" }));
    expect(bodies[0]).not.toContain("not captured");
    expect(last).toContain("- Screenshot: not captured by this journey");
    expect(last).toContain("- Runtime log: [open]");
  });

  test("its files stay with the run, and files that cannot be published are named", async () => {
    const dir = await evidenceDir({
      "a-one/01-send-failed.png": PNG,
      "a-one/session.json": '{"note":"token=ghp_abcdefghijklmnopqrstuvwxyz"}',
      "playwright/x/error-context.md": "- main: no card",
      "playwright/x/trace.zip": "PK",
      "b-two/01-other.png": PNG,
    });
    const { result, last } = await publish(dir);
    const kept = join(root, "failed-evidence", "a-one");
    expect(result.evidence.kept).toEqual([
      "a-one/01-send-failed.png",
      "playwright/x/error-context.md",
    ]);
    expect(await readFile(join(kept, "playwright/x/error-context.md"), "utf8")).toContain(
      "no card",
    );
    expect(await Bun.file(join(kept, "playwright/x/trace.zip")).exists()).toBe(false);
    expect(await Bun.file(join(kept, "a-one/session.json")).exists()).toBe(false);
    expect(last).toContain("gh run download 42 -R MikeBild/subkit");
    expect(last).toContain(
      "Left out: `playwright/x/trace.zip` (it cannot be checked for credentials)",
    );
    expect(last).toContain("Left out: `a-one/session.json` (it may contain a credential)");
    expect(publicProblem(last)).toBeNull();
  });

  test("the comment on a known issue carries the same facts", async () => {
    const dir = await evidenceDir({ "a-one/01-send-failed.png": PNG });
    const { bodies } = await publish(dir);
    process.env.FAKE_GH_REFUSE = "no access";
    const known: IssueRef = { number: 7, state: "open", body: bodies[0]!, labels: [] };
    const { last } = await publish(dir, [known]);
    expect(last).toContain("Still failing on");
    expect(last).toMatch(/Screenshot: captured, but not attached: .*no access/);
    expect(last).toContain("failed-evidence/a-one");
  });
});

describe("the actual result of a failed step", () => {
  const error = new Error(
    "expect(received).toBe(expected)\n\nExpected: true\nReceived: false\n\nCall Log:\n- Timeout 30000ms exceeded while waiting on the predicate",
  );

  test("goes past the call log heading and says what the page showed", () => {
    expect(errorText(error, "Plan the route\n\n  Saving failed ")).toBe(
      "expect(received).toBe(expected) · Expected: true · Received: false · Timeout 30000ms exceeded while waiting on the predicate · The page showed: Plan the route Saving failed",
    );
  });

  test("leaves the page out when it could not be read", () => {
    expect(errorText(error)).toEndWith("waiting on the predicate");
  });
});
