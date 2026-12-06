import type { JourneyStatus } from "./catalog.ts";
import {
  FEATURE_ID,
  indexRows,
  NEXT_FREE_ID,
  OBSERVABLE,
  precheckSpec,
  sectionsOf,
  unquoted,
  VAGUE,
} from "./spec-rules.ts";

export const FEATURE_STATUSES = ["Roadmap", "Spec ready", "In progress", "Built", "Done"] as const;
export type FeatureStatus = (typeof FEATURE_STATUSES)[number];
const PROOF_REQUIRED: ReadonlySet<string> = new Set(["In progress", "Built", "Done"]);

export const PROOF_KINDS = ["test", "story", "journey"] as const;
export type ProofKind = (typeof PROOF_KINDS)[number];

export interface Proof {
  readonly kind: ProofKind;
  readonly ref: string;
  readonly anchor?: string;
}

export interface FeatureTree {
  readonly index: string | null;
  readonly folders: readonly string[];
  readonly specs: ReadonlyMap<string, string | null>;
  readonly target: string | null;
  readonly journeys: ReadonlyMap<string, JourneyStatus>;
  readonly read: (path: string) => string | null;
}

export interface FeatureReport {
  readonly problems: readonly string[];
  readonly specs: number;
  readonly criteria: number;
  readonly proofs: number;
}

const PROOF_SUFFIX = /\s+Proof:\s+(.+)$/;
const CRITERION = /^\s*[-*]\s+(AC-\d+):\s*(.+)$/;
const INDEX_PATH = "features/INDEX.md";
const TARGET_PATH = "packages/ui/contract/TARGET.md";

export function parseProofs(
  text: string,
): { readonly claim: string; readonly proofs: Proof[] } | string {
  const match = PROOF_SUFFIX.exec(text);
  if (!match?.[1]) return { claim: text, proofs: [] };
  const proofs: Proof[] = [];
  for (const item of match[1].split(/;\s*/)) {
    const [kind = "", ...rest] = item.trim().split(/\s+/);
    const value = rest.join(" ");
    if (!(PROOF_KINDS as readonly string[]).includes(kind) || !value)
      return `cannot read the proof "${item.trim()}"; write test path, story path#Export or journey id, separated by ";"`;
    const hash = value.indexOf("#");
    const ref = hash === -1 ? value : value.slice(0, hash);
    const anchor = hash === -1 ? "" : value.slice(hash + 1).trim();
    proofs.push({ kind: kind as ProofKind, ref, ...(anchor ? { anchor } : {}) });
  }
  return { claim: text.slice(0, match.index).trimEnd(), proofs };
}

export function proofProblem(
  proof: Proof,
  tree: FeatureTree,
  status = "Spec ready",
): string | null {
  if (proof.kind === "journey") {
    const state = tree.journeys.get(proof.ref);
    if (!state) return `journey ${proof.ref} is not in qa/journeys/catalog.json`;
    return state === "automated" || !PROOF_REQUIRED.has(status)
      ? null
      : `journey ${proof.ref} is "${state}", so it proves nothing for a "${status}" spec yet`;
  }
  const suffix = proof.kind === "test" ? /\.test\.tsx?$/ : /\.stories\.tsx$/;
  if (!suffix.test(proof.ref)) return `${proof.kind} ${proof.ref} is not a ${proof.kind} file`;
  const content = tree.read(proof.ref);
  if (content === null) return `${proof.kind} ${proof.ref} does not exist`;
  if (!proof.anchor) return null;
  const found =
    proof.kind === "story"
      ? new RegExp(`export const ${proof.anchor}\\b`).test(content)
      : content.includes(proof.anchor);
  return found
    ? null
    : proof.kind === "story"
      ? `story ${proof.ref} exports no story ${proof.anchor}`
      : `test ${proof.ref} has no test named "${proof.anchor}"`;
}

export function claimProblems(ac: string, claim: string): string[] {
  const problems: string[] = [];
  const vague = VAGUE.exec(unquoted(claim));
  if (vague && !/\d/.test(claim))
    problems.push(
      `${ac} says "${vague[1]}" before its proof without a number; say what is measured or shown.`,
    );
  if (!OBSERVABLE.test(claim) || claim.replace(/[^A-Za-z]/g, "").length < 12)
    problems.push(
      `${ac} has no observable result before its proof; say what the user sees or what the API returns.`,
    );
  return problems;
}

export const targetScreens = (markdown: string): string[] =>
  [...markdown.matchAll(/^## (.+)$/gm)].map((m) => (m[1] ?? "").trim());

export const targetsOf = (spec: string): string[] => {
  const intro = spec.split(/^## /m)[0] ?? "";
  const line = /^Target:[ \t]*(\S.*)$/m.exec(intro)?.[1];
  return line
    ? line
        .split(/;\s*/)
        .map((name) => name.trim())
        .filter(Boolean)
    : [];
};

interface SpecResult {
  readonly problems: string[];
  readonly criteria: number;
  readonly proofs: number;
}

function checkSpec(
  id: string,
  status: string,
  path: string,
  spec: string,
  tree: FeatureTree,
): SpecResult {
  const problems = precheckSpec(spec, id).map((problem) => `${path}: ${problem}`);
  const acs = sectionsOf(spec).find((s) => s.name.toLowerCase() === "acceptance criteria");
  let criteria = 0;
  let proofs = 0;
  for (const line of acs?.lines ?? []) {
    const m = CRITERION.exec(line);
    if (!m?.[1] || !m[2]) continue;
    criteria += 1;
    const parsed = parseProofs(m[2]);
    if (typeof parsed === "string") {
      problems.push(`${path}: ${m[1]} ${parsed}`);
      continue;
    }
    for (const problem of claimProblems(m[1], parsed.claim)) problems.push(`${path}: ${problem}`);
    if (!parsed.proofs.length && PROOF_REQUIRED.has(status))
      problems.push(
        `${path}: ${m[1]} names no proof, but ${id} is "${status}"; add "Proof: test path".`,
      );
    for (const proof of parsed.proofs) {
      proofs += 1;
      const problem = proofProblem(proof, tree, status);
      if (problem) problems.push(`${path}: ${m[1]} ${problem}`);
    }
  }
  return { problems, criteria, proofs };
}

function checkIndex(index: string, tree: FeatureTree, problems: string[]): void {
  const rows = indexRows(index);
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.id)) problems.push(`${INDEX_PATH}: ${row.id} appears twice.`);
    seen.add(row.id);
    if (!(FEATURE_STATUSES as readonly string[]).includes(row.status))
      problems.push(
        `${INDEX_PATH}: ${row.id} has status "${row.status}"; use one of ${FEATURE_STATUSES.join(", ")}.`,
      );
    if (!row.folder) {
      if (row.status !== "Roadmap")
        problems.push(`${INDEX_PATH}: ${row.id} needs its folder features/${row.id}-slug.`);
      continue;
    }
    const folder = row.folder.slice("features/".length);
    if (!folder.startsWith(`${row.id}-`))
      problems.push(
        `${INDEX_PATH}: ${row.id} points at ${row.folder}, which does not start with ${row.id}-.`,
      );
    if (!tree.folders.includes(folder))
      problems.push(`${INDEX_PATH}: ${row.folder} does not exist.`);
  }
  const listed = new Set(rows.map((row) => row.folder.slice("features/".length)));
  for (const folder of tree.folders)
    if (!listed.has(folder)) problems.push(`${INDEX_PATH}: features/${folder} has no row.`);
  const nextLines = index.split("\n").filter((line) => NEXT_FREE_ID.test(line));
  if (nextLines.length !== 1) {
    problems.push(
      `${INDEX_PATH}: write exactly one "Next free ID:" line, found ${nextLines.length}.`,
    );
    return;
  }
  const next = NEXT_FREE_ID.exec(nextLines[0] ?? "")?.[1] ?? "";
  const [prefix, number] = next.split("-");
  const top = Math.max(
    0,
    ...rows
      .filter((row) => row.id.startsWith(`${prefix}-`))
      .map((row) => Number(row.id.split("-")[1])),
  );
  if (!FEATURE_ID.test(next) || Number(number) <= top)
    problems.push(
      `${INDEX_PATH}: Next free ID is ${next}, but ${prefix}-${top} is taken; write ${prefix}-${top + 1}.`,
    );
}

export function checkFeatures(tree: FeatureTree): FeatureReport {
  const problems: string[] = [];
  if (tree.index === null)
    return { problems: [`${INDEX_PATH} is missing.`], specs: 0, criteria: 0, proofs: 0 };
  checkIndex(tree.index, tree, problems);
  const screens = tree.target === null ? null : targetScreens(tree.target);
  if (screens === null) problems.push(`${TARGET_PATH} is missing.`);
  const covered = new Set<string>();
  let criteria = 0;
  let proofs = 0;
  let specs = 0;
  for (const row of indexRows(tree.index)) {
    if (!row.folder) continue;
    const path = `${row.folder}/spec.md`;
    const spec = tree.specs.get(row.folder.slice("features/".length));
    if (spec === undefined) continue;
    if (spec === null) {
      problems.push(`${path} is missing.`);
      continue;
    }
    specs += 1;
    const result = checkSpec(row.id, row.status, path, spec, tree);
    problems.push(...result.problems);
    criteria += result.criteria;
    proofs += result.proofs;
    for (const name of targetsOf(spec)) {
      if (screens && !screens.includes(name))
        problems.push(`${path}: Target names "${name}", which is no section of ${TARGET_PATH}.`);
      covered.add(name);
    }
  }
  for (const screen of screens ?? [])
    if (!covered.has(screen))
      problems.push(`${TARGET_PATH}: no spec names "${screen}" in its Target line.`);
  return { problems, specs, criteria, proofs };
}
