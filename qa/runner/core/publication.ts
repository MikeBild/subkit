import type { Journey, Severity } from "./catalog.ts";
import type { CaseVerdict } from "./outcome.ts";
import { type Subject, subjectLabel } from "./subject.ts";

export const EVIDENCE_KINDS = [
  "screenshot",
  "runtime_log",
  "cli_trace",
  "http_trace",
  "api_payload",
  "diagnostic",
] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export const EVIDENCE_LABELS: Readonly<Record<EvidenceKind, string>> = {
  screenshot: "Screenshot",
  runtime_log: "Runtime log",
  cli_trace: "CLI trace",
  http_trace: "HTTP trace",
  api_payload: "API payload",
  diagnostic: "Diagnostic",
};

export interface PublishedEvidence {
  readonly kind: EvidenceKind;
  readonly url: string;
  readonly sha256: string;
}

export interface EvidenceReport {
  readonly attached: readonly PublishedEvidence[];
  readonly failed: readonly { readonly kind: EvidenceKind; readonly reason: string }[];
  readonly kept: readonly string[];
  readonly withheld: readonly { readonly file: string; readonly reason: string }[];
}

export interface Finding {
  readonly journey: Journey;
  readonly verdict: CaseVerdict;
  readonly suite: string;
  readonly subject: Subject;
  readonly runUrl: string;
  readonly severity: Severity;
}

const CREDENTIAL_FIELD = "(?:api[_ -]?key|token|secret|password|cookie)";
const TOKEN_PATTERNS: readonly RegExp[] = [
  /\b(?:ghp|gho|ghu|ghs|github_pat|wf_live)_[A-Za-z0-9_-]{16,}(?![A-Za-z0-9_-])/,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
  /\bsk-[A-Za-z0-9_-]{16,}\b/i,
  /\b(?:bearer|basic)\s+[A-Za-z0-9._~+/-]{20,}\b/i,
  new RegExp(`\\b${CREDENTIAL_FIELD}\\s*[:=]\\s*[^\\s,;]{8,}`, "i"),
  /[?&](?:api[_-]?key|token|secret|password|signature|sig)=([^&\s]{8,})/i,
  /\bwhsec_[A-Za-z0-9+/=_-]{16,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];
const PRIVATE_REF =
  /(?:\bsubkit-qa(?:[/.#\s]|$)|\bsubkit-fixer\b|\/Users\/|\/home\/|\/workspace\/|\/tmp\/|\/root\/|[A-Za-z]:\\Users\\|\b(?:file|sandbox):\/\/)/i;
const URL_PATTERN = /\bhttps?:\/\/[^\s<>"'`\])]+/gi;
const ALLOWED_URL = [
  /^https:\/\/github\.com\/MikeBild\/subkit(?:\/(?:blob|tree|issues|releases|actions\/runs)\/[^\s]+)?$/i,
  /^https:\/\/github\.com\/user-attachments\/(?:assets|files)\/[\w.-]+(?:\/[\w.-]+)?$/i,
  /^https:\/\/api\.github\.com\/repos\/MikeBild\/subkit\/issues\/\d+\/artifacts\/\d+$/i,
];

const unescapeMarkdown = (value: string): string =>
  value
    .replace(/\\([[\]()< >:/])/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

export const containsSecret = (value: string): boolean => {
  const normalized = decodeURIComponentSafe(unescapeMarkdown(value));
  return TOKEN_PATTERNS.some((pattern) => pattern.test(normalized));
};

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

const PRIVATE_PATH =
  /(?:\/Users|\/home|\/workspace|\/tmp|\/private\/tmp|\/private\/var|\/var\/folders|\/root|\/runner|[A-Za-z]:\\Users)[^\s"'`)\]]*/g;

export function redact(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  let result = value
    .replace(PRIVATE_PATH, "<runtime path>")
    .replace(/\bsubkit-(?:qa|fixer)\b/gi, "<retired repository>");
  for (const pattern of TOKEN_PATTERNS)
    result = result.replace(
      new RegExp(pattern.source, `${pattern.flags.replace("g", "")}g`),
      "<redacted>",
    );
  return result
    .replace(/</g, "‹")
    .replace(/>/g, "›")
    .replace(/https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?/g, "local engine")
    .replace(URL_PATTERN, (url) =>
      ALLOWED_URL.some((pattern) => pattern.test(url))
        ? url
        : url.replace(/^https?:\/\/(?:www\.)?/, ""),
    );
}

export function publicProblem(markdown: string): string | null {
  if (containsSecret(markdown)) return "possible credential value";
  const withoutMarkers = markdown.replace(/<!-- subkit-journey:[a-z0-9-]+:[0-9a-f]{16} -->/g, "");
  if (PRIVATE_REF.test(decodeURIComponentSafe(withoutMarkers))) return "private reference";
  if (/<\s*(?:\/?[a-z][a-z0-9:-]*(?=[\s/>])|[!?])/i.test(withoutMarkers)) return "raw HTML";
  for (const url of withoutMarkers.match(URL_PATTERN) ?? []) {
    const clean = url.replace(/[.,]+$/, "");
    if (!ALLOWED_URL.some((pattern) => pattern.test(clean))) return `unapproved link ${clean}`;
  }
  return null;
}

const signatureOf = (verdict: CaseVerdict): string =>
  (verdict.expected ?? "")
    .toLowerCase()
    .replace(/[0-9a-f]{8,}/g, "#")
    .replace(/\d+/g, "#")
    .replace(/\s+/g, " ")
    .trim();

export async function markerOf(journeyId: string, verdict: CaseVerdict): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([journeyId, signatureOf(verdict)]));
  const digest = Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");
  return `<!-- subkit-journey:${journeyId}:${digest.slice(0, 16)} -->`;
}

export const journeyMarkerPrefix = (journeyId: string): string =>
  `<!-- subkit-journey:${journeyId}:`;

export function labelsFor(finding: Pick<Finding, "journey" | "severity">): readonly string[] {
  return [
    "bug",
    "found-by-qa",
    `severity:${finding.severity}`,
    `surface:${finding.journey.surface}`,
  ];
}

const titleCase = (id: string): string => {
  const words = id.replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export function issueTitle(finding: Finding): string {
  return `[${finding.journey.surface}] ${titleCase(finding.journey.id)}`.slice(0, 200);
}

const quoteBlock = (value: string | undefined, fallback: string): string =>
  (value?.trim() ? value.trim() : fallback)
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");

export function specLink(journey: Journey, ref: string): string {
  return `https://github.com/MikeBild/subkit/blob/${ref}/qa/journeys/${journey.surface}/${journey.id}.md`;
}

export function reproduceCommand(finding: Finding): string {
  const target =
    finding.subject.kind === "main" ? `main=${finding.subject.commit}` : finding.subject.tag;
  return `bun qa/runner/cli.ts run --target ${target} --only ${finding.journey.id}`;
}

const oneLine = (value: string): string =>
  (redact(value) ?? "").replace(/\s+/g, " ").trim().slice(0, 300);

const MAX_LISTED_FILES = 6;
const listed = (files: readonly string[]): string =>
  files
    .slice(0, MAX_LISTED_FILES)
    .map((file) => `\`${oneLine(file)}\``)
    .join(", ") +
  (files.length > MAX_LISTED_FILES ? ` and ${files.length - MAX_LISTED_FILES} more` : "");

const runFiles = (finding: Finding, report: EvidenceReport): string[] => {
  const run = /\/actions\/runs\/(\d+)/.exec(finding.runUrl)?.[1];
  return [
    ...(report.kept.length
      ? [
          `- Files in the [workflow run](${finding.runUrl}), kept for 14 days under \`failed-evidence/${finding.journey.id}\`: ${listed(report.kept)}`,
          ...(run
            ? [`- Download them with \`gh run download ${run} -R MikeBild/subkit -p "journeys-*"\``]
            : []),
        ]
      : []),
    ...report.withheld.map(
      ({ file, reason }) => `- Left out: \`${oneLine(file)}\` (${oneLine(reason)})`,
    ),
  ];
};

function evidenceSection(finding: Finding, report: EvidenceReport): string {
  const lines = EVIDENCE_KINDS.flatMap((kind) => {
    const label = EVIDENCE_LABELS[kind];
    const entries = [
      ...report.attached
        .filter((entry) => entry.kind === kind)
        .map((entry) => `- ${label}: [open](${entry.url}) (SHA-256 \`${entry.sha256}\`)`),
      ...report.failed
        .filter((entry) => entry.kind === kind)
        .map((entry) => `- ${label}: captured, but not attached: ${oneLine(entry.reason)}`),
    ];
    return entries.length ? entries : [`- ${label}: not captured by this journey`];
  });
  const artifact = /\/issues\/(\d+)\/artifacts\/\d+$/.exec(report.attached[0]?.url ?? "")?.[1];
  return [
    ...lines,
    ...(artifact
      ? [
          `- The last part of each link is its number: \`gh issue artifact download ${artifact} NUMBER -R MikeBild/subkit -O -\``,
        ]
      : []),
    ...runFiles(finding, report),
  ].join("\n");
}

export function issueBody(finding: Finding, marker: string, report: EvidenceReport | null): string {
  const { journey, verdict, subject } = finding;
  const criteria = journey.criteria?.length
    ? journey.criteria.map((criterion, index) => `${index + 1}. ${criterion}`).join("\n")
    : `1. ${journey.expected ?? journey.goal ?? "See the journey spec"}`;
  const tested =
    subject.kind === "main"
      ? `\`main\` at [\`${subject.commit.slice(0, 12)}\`](https://github.com/MikeBild/subkit/tree/${subject.commit}), engine image digest \`${subject.artifactSha256}\``
      : `release [${subject.tag}](https://github.com/MikeBild/subkit/releases/tag/${subject.tag}), engine image digest \`${subject.artifactSha256}\``;
  return [
    `A reviewed end-user journey failed on ${subjectLabel(subject)}.`,
    "",
    "## Journey",
    "",
    `- **Journey:** [\`${journey.id}\`](${specLink(journey, "main")})`,
    `- **Surface:** ${journey.surface}${journey.channel ? ` (${journey.channel})` : ""}`,
    journey.persona ? `- **Who:** ${journey.persona}` : "",
    journey.given ? `- **Given:** ${journey.given}` : "",
    journey.action ? `- **When:** ${journey.action}` : "",
    "",
    "## Acceptance criteria",
    "",
    criteria,
    "",
    "## Expected",
    "",
    quoteBlock(redact(verdict.expected ?? journey.expected), "See the acceptance criteria"),
    "",
    "## Actual",
    "",
    quoteBlock(
      redact(verdict.actual),
      "The journey reported a failure without a message; see the evidence",
    ),
    "",
    "## Tested subject",
    "",
    `- ${tested}`,
    `- Suite \`${finding.suite}\`, [workflow run](${finding.runUrl})`,
    "",
    "## Reproduce",
    "",
    "```sh",
    reproduceCommand(finding),
    "```",
    "",
    "## Evidence",
    "",
    report
      ? evidenceSection(finding, report)
      : `See the [workflow run](${finding.runUrl}) until the evidence is attached.`,
    "",
    marker,
  ]
    .filter((line, index, all) => !(line === "" && all[index - 1] === ""))
    .join("\n");
}

export function stillFailingComment(finding: Finding, report: EvidenceReport): string {
  const links = report.attached
    .map((entry) => `[${EVIDENCE_LABELS[entry.kind]}](${entry.url})`)
    .join(" · ");
  const notes = [
    ...report.failed.map(
      ({ kind, reason }) =>
        `- ${EVIDENCE_LABELS[kind]}: captured, but not attached: ${oneLine(reason)}`,
    ),
    ...runFiles(finding, report),
  ];
  return [
    `Still failing on ${subjectLabel(finding.subject)} ([workflow run](${finding.runUrl})).`,
    "",
    quoteBlock(redact(finding.verdict.actual), "No new message"),
    links ? `\n${links}` : "",
    notes.length ? `\n${notes.join("\n")}` : "",
  ].join("\n");
}

export function verifiedComment(journeyId: string, subject: Subject, runUrl: string): string {
  return `Journey \`${journeyId}\` passed on ${subjectLabel(subject)} ([workflow run](${runUrl})).`;
}

export function severityOf(journey: Journey): Severity {
  return journey.severity ?? "major";
}

export function diagnosticTail(log: string, maxLines = 40): string {
  return log
    .replace(/\r/g, "")
    .split("\n")
    .filter((line) => line.trim() && !containsSecret(line))
    .slice(-maxLines)
    .map((line) => (redact(line) ?? "").slice(0, 240))
    .join("\n");
}
