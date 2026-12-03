import { EVIDENCE_KINDS, type EvidenceKind } from "./publication.ts";

export interface EvidenceFile {
  readonly path: string;
  readonly size: number;
}

export interface SelectedEvidence {
  readonly kind: EvidenceKind;
  readonly path: string;
}

export const MAX_EVIDENCE_BYTES = 20 * 1024 * 1024;
const IMAGE = /\.(?:png|jpe?g|webp|gif)$/i;
const TEXT = /\.(?:jsonl?|log|txt|har|md)$/i;

export function kindOf(path: string): EvidenceKind | null {
  const name = path.toLowerCase();
  if (IMAGE.test(name)) return "screenshot";
  if (!TEXT.test(name)) return null;
  if (/\bcli[-_]|cli-runtime|cli-debug|transcript/.test(name)) return "cli_trace";
  if (/http|requests?|\.har$|fetch|mcp-/.test(name)) return "http_trace";
  if (/engine|runtime|containers|app-log|\.log$|desktop-log|startup/.test(name))
    return "runtime_log";
  if (/payload|response|body|receipt|result|cases|spec-results/.test(name)) return "api_payload";
  return "diagnostic";
}

const relatedTo = (path: string, caseId: string): boolean =>
  path.toLowerCase().includes(caseId.toLowerCase());

export function selectEvidence(
  files: readonly EvidenceFile[],
  caseId: string,
  declared: readonly string[],
): readonly SelectedEvidence[] {
  const usable = files.filter(
    (file) => file.size > 0 && file.size <= MAX_EVIDENCE_BYTES && kindOf(file.path),
  );
  const score = (file: EvidenceFile): number =>
    (declared.some((entry) => file.path.endsWith(entry))
      ? 0
      : relatedTo(file.path, caseId)
        ? 1
        : 2) *
      1e9 +
    file.size;
  const chosen = new Map<EvidenceKind, SelectedEvidence>();
  const screenshots: SelectedEvidence[] = [];
  for (const file of [...usable].sort(
    (a, b) => score(a) - score(b) || a.path.localeCompare(b.path),
  )) {
    const kind = kindOf(file.path)!;
    if (kind === "screenshot") {
      if (
        screenshots.length < 2 &&
        (relatedTo(file.path, caseId) ||
          declared.some((d) => file.path.endsWith(d)) ||
          screenshots.length === 0)
      )
        screenshots.push({ kind, path: file.path });
      continue;
    }
    if (!chosen.has(kind)) chosen.set(kind, { kind, path: file.path });
  }
  return [
    ...screenshots,
    ...[...chosen.values()].sort(
      (a, b) => EVIDENCE_KINDS.indexOf(a.kind) - EVIDENCE_KINDS.indexOf(b.kind),
    ),
  ];
}
