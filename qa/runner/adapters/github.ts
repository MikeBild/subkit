import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import type { EvidenceKind, PublishedEvidence } from "../core/publication.ts";
import { capture } from "./system.ts";

export interface IssueRef {
  readonly number: number;
  readonly state: "open" | "closed";
  readonly body: string;
  readonly labels: readonly string[];
}

export interface GithubClient {
  issuesWithLabel(label: string): Promise<readonly IssueRef[]>;
  issueState(number: number): Promise<IssueRef["state"]>;
  createIssue(title: string, body: string, labels: readonly string[]): Promise<number>;
  editIssueBody(number: number, body: string): Promise<void>;
  comment(number: number, body: string): Promise<void>;
  reopen(number: number): Promise<void>;
  addLabels(number: number, labels: readonly string[]): Promise<void>;
  ensureLabels(
    labels: readonly {
      readonly name: string;
      readonly color: string;
      readonly description: string;
    }[],
  ): Promise<void>;
  uploadEvidence(
    number: number,
    name: string,
    kind: EvidenceKind,
    path: string,
  ): Promise<PublishedEvidence>;
}

/** The issue calls for one issue that opens, changes and closes with what it describes. */
export interface ClosableIssues
  extends Pick<
    GithubClient,
    "issuesWithLabel" | "createIssue" | "editIssueBody" | "comment" | "reopen"
  > {
  close(number: number): Promise<void>;
}

const IMAGE_URL = /^https:\/\/github\.com\/user-attachments\/assets\/[0-9a-f-]+$/;
const URL_TOKEN = /[\s"'<>()[\]]+/;
const MAX_BYTES = 20 * 1024 * 1024;
const IMAGE_SIGNATURES: readonly (readonly number[])[] = [
  [0x89, 0x50, 0x4e, 0x47],
  [0xff, 0xd8, 0xff],
  [0x47, 0x49, 0x46, 0x38],
  [0x52, 0x49, 0x46, 0x46],
];

const sha256 = (data: Uint8Array): string => createHash("sha256").update(data).digest("hex");

export function githubClient(repo: string, cwd: string): GithubClient & ClosableIssues {
  const gh = (...args: string[]) => capture(["gh", ...args], cwd);
  const artifact = (...args: string[]) => gh("issue", "artifact", ...args, "-R", repo);
  return {
    async issuesWithLabel(label) {
      const raw = await gh(
        "api",
        "--paginate",
        "--slurp",
        `repos/${repo}/issues?state=all&per_page=100&labels=${encodeURIComponent(label)}`,
      );
      const pages = JSON.parse(raw) as {
        number: number;
        state: string;
        body: string | null;
        pull_request?: unknown;
        labels: { name: string }[];
      }[][];
      return pages
        .flat()
        .filter((issue) => !issue.pull_request)
        .map((issue) => ({
          number: issue.number,
          state: issue.state === "closed" ? "closed" : "open",
          body: issue.body ?? "",
          labels: issue.labels.map((entry) => entry.name),
        }));
    },
    async issueState(number) {
      const issue = JSON.parse(await gh("api", `repos/${repo}/issues/${number}`)) as {
        state: string;
      };
      return issue.state === "closed" ? "closed" : "open";
    },
    async createIssue(title, body, labels) {
      const output = await gh(
        "issue",
        "create",
        "-R",
        repo,
        "--title",
        title,
        "--body",
        body,
        ...labels.flatMap((label) => ["--label", label]),
      );
      const number = Number(/\/issues\/(\d+)/.exec(output)?.[1]);
      if (!Number.isInteger(number)) throw new Error("GitHub returned no issue number");
      return number;
    },
    async editIssueBody(number, body) {
      await gh("issue", "edit", String(number), "-R", repo, "--body", body);
    },
    async comment(number, body) {
      await gh("issue", "comment", String(number), "-R", repo, "--body", body);
    },
    async reopen(number) {
      await gh("issue", "reopen", String(number), "-R", repo);
    },
    async close(number) {
      await gh("issue", "close", String(number), "-R", repo);
    },
    async addLabels(number, labels) {
      await gh(
        "issue",
        "edit",
        String(number),
        "-R",
        repo,
        ...labels.flatMap((label) => ["--add-label", label]),
      );
    },
    async ensureLabels(labels) {
      for (const label of labels)
        await gh(
          "label",
          "create",
          label.name,
          "-R",
          repo,
          "--color",
          label.color,
          "--description",
          label.description,
          "--force",
        );
    },
    async uploadEvidence(number, name, kind, path) {
      const data = new Uint8Array(await readFile(path));
      if (data.length === 0 || data.length > MAX_BYTES)
        throw new Error(`Evidence ${name} is empty or too large`);
      const digest = sha256(data);
      const folder = await mkdtemp(join(tmpdir(), "subkit-evidence-"));
      try {
        let flags: string[];
        if (kind === "screenshot") {
          if (
            !IMAGE_SIGNATURES.some((signature) =>
              signature.every((byte, index) => data[index] === byte),
            )
          )
            throw new Error(`Evidence ${name} is not an image`);
          const staged = join(folder, `screenshot${extname(path).toLowerCase()}`);
          await writeFile(staged, data);
          flags = [
            "--body",
            `Screenshot · SHA-256 ${digest}`,
            "--attach",
            `${staged}#Screenshot of the failing journey`,
          ];
        } else {
          const staged = join(folder, "evidence.txt");
          await writeFile(staged, new TextDecoder("utf-8", { fatal: true }).decode(data));
          flags = ["--body-file", staged];
        }
        await artifact("create", String(number), "--name", name, ...flags);
        const listed = JSON.parse(
          await artifact("list", String(number), "--json", "number,name,url"),
        ) as { number: number; name: string; url?: string }[];
        const entry = listed.filter((item) => item.name === name).at(-1);
        if (!entry) throw new Error(`GitHub lists no artifact named ${name}`);
        const downloaded = new Uint8Array(
          Buffer.from(await artifact("download", String(number), String(entry.number), "-O", "-")),
        );
        const url = entry.url?.startsWith(`https://github.com/${repo}/`)
          ? entry.url
          : `https://api.github.com/repos/${repo}/issues/${number}/artifacts/${entry.number}`;
        if (kind !== "screenshot") {
          const published = new TextDecoder().decode(downloaded);
          if (published.trimEnd() !== new TextDecoder().decode(data).trimEnd())
            throw new Error(`Uploaded ${name} differs from the local bytes`);
          return { kind, url, sha256: sha256(downloaded) };
        }
        const images = [
          ...new Set(
            new TextDecoder()
              .decode(downloaded)
              .split(URL_TOKEN)
              .filter((token) => IMAGE_URL.test(token)),
          ),
        ];
        if (images.length !== 1) throw new Error(`Expected one uploaded image for ${name}`);
        const fetched = new Uint8Array(await (await fetch(images[0]!)).arrayBuffer());
        if (fetched.length && sha256(fetched) !== digest)
          throw new Error(`Uploaded ${name} differs from the local bytes`);
        return { kind, url: images[0]!, sha256: digest };
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    },
  };
}
