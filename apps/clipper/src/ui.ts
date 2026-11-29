import { apiUrl } from "./clipper.ts";
import type { CaptureDiagnostic } from "./types.ts";

export { type Copy, copy, type Language } from "./copy.ts";

import { type Copy, copy, type Language } from "./copy.ts";

export function language(value?: string): Language {
  return value === "de" || (!value && navigator.language.toLowerCase().startsWith("de"))
    ? "de"
    : "en";
}

export function applyText(values: Copy): void {
  document.querySelectorAll<HTMLElement>("[data-i18n]").forEach((element) => {
    const key = element.dataset.i18n as keyof Copy | undefined;
    if (key) element.textContent = values[key];
  });
  document.querySelectorAll<HTMLElement>("[data-i18n-label]").forEach((element) => {
    const key = element.dataset.i18nLabel as keyof Copy | undefined;
    if (key) element.setAttribute("aria-label", values[key]);
  });
}

export const helpPath = "/cockpit/docs/web-clipper";

export function helpUrl(engineUrl: string | undefined): string | undefined {
  return engineUrl ? apiUrl(engineUrl, helpPath) : undefined;
}

export function showHelpLink(link: HTMLAnchorElement | null, engineUrl: string | undefined): void {
  if (!link) return;
  const url = helpUrl(engineUrl);
  link.hidden = !url;
  link.href = url || "about:blank";
}

export function updateNoticeText(values: Copy, version: string): string {
  return values.updateAvailable.replace("{version}", version);
}

export function offersHelp(values: Copy, message: string): boolean {
  return [
    values.invalidApiKey,
    values.missingIntakeReadPermission,
    values.missingIntakeWritePermission,
    values.connectionFailed,
    values.apiResponseFailed,
    values.intakeUnavailable,
  ].some((troubleshooting) => message.startsWith(troubleshooting));
}

export interface WorkerCopy {
  page: string;
  selection: string;
  engineRequired: string;
  captureFailed: string;
  noActiveTab: string;
  draftMissing: string;
  draftIdentityChanged: string;
  draftInvalid: string;
  pageChanged: string;
  engineChanged: string;
}

export const workerCopy: Record<Language, WorkerCopy> = {
  de: {
    page: "Seite in SubKit sichern",
    selection: "Auswahl in SubKit sichern",
    engineRequired: "Lege vor dem Erfassen eine Engine-Adresse fest.",
    captureFailed: "Die Seite konnte nicht erfasst werden.",
    noActiveTab: "Es ist kein aktiver Tab verfügbar.",
    draftMissing: "Der Entwurf ist nicht mehr verfügbar.",
    draftIdentityChanged: "Der Entwurf gehört nicht mehr zu dieser Seite oder Engine.",
    draftInvalid: "Der Entwurf ist ungültig.",
    pageChanged: "Die Seite hat sich während der Erfassung geändert. Erfasse sie erneut.",
    engineChanged:
      "Die Engine-Adresse hat sich während der Erfassung geändert. Erfasse die Seite erneut.",
  },
  en: {
    page: "Save page to SubKit",
    selection: "Save selection to SubKit",
    engineRequired: "Set an engine address before capturing.",
    captureFailed: "The page could not be captured.",
    noActiveTab: "No active tab is available.",
    draftMissing: "The draft is no longer available.",
    draftIdentityChanged: "The draft identity changed.",
    draftInvalid: "The draft is invalid.",
    pageChanged: "The page changed while it was being captured. Capture it again.",
    engineChanged:
      "The engine address changed while the page was being captured. Capture it again.",
  },
};

export function intakeReviewPrompt(values: Copy, collection: string): string {
  return values.reviewPrompt.replace("{collection}", collection);
}

export function intakeItemReviewPrompt(values: Copy): string {
  return values.reviewItemPrompt;
}

export function intakeItemReviewParams(values: Copy, itemId: string): Record<string, string> {
  return {
    intake_item_ids: itemId,
    references: `intake_item:${itemId}`,
    prompt: intakeItemReviewPrompt(values),
  };
}

export function contentSummary(value: string): { characters: number; words: number } {
  return {
    characters: value.length,
    words: value.trim() ? value.trim().split(/\s+/).length : 0,
  };
}

export function previewText(value: string): string {
  return value
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "• ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]/g, "")
    .trim();
}

export interface PreviewBlock {
  kind: "heading" | "list" | "paragraph";
  text: string;
}

function previewInline(value: string): string {
  return value
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]/g, "")
    .trim();
}

export function previewBlocks(value: string): PreviewBlock[] {
  const blocks: PreviewBlock[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    const text = previewInline(paragraph.join(" "));
    if (text) blocks.push({ kind: "paragraph", text });
    paragraph = [];
  };
  for (const line of value.split("\n")) {
    const heading = line.match(/^#{1,6}\s+(.+)$/);
    const list = line.match(/^\s*[-*+]\s+(.+)$/);
    if (heading) {
      flush();
      blocks.push({ kind: "heading", text: previewInline(heading[1]!) });
    } else if (list) {
      flush();
      blocks.push({ kind: "list", text: previewInline(list[1]!) });
    } else if (!line.trim()) {
      flush();
    } else {
      paragraph.push(line);
    }
  }
  flush();
  return blocks;
}

export function isCapturablePageUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export function isSourceWindow(sourceWindowId: number | undefined, windowId: number): boolean {
  return sourceWindowId === undefined || sourceWindowId === windowId;
}

export interface CapturedSections {
  description?: string;
  transcript?: string;
}

export interface GeneratedSectionSelection {
  description: boolean;
  transcript: boolean;
}

function composedSections(
  sections: CapturedSections,
  selection: GeneratedSectionSelection,
  headings: { description: string; transcript: string },
): string {
  const parts: string[] = [];
  if (selection.description && sections.description) {
    parts.push(`## ${headings.description}\n\n${sections.description}`);
  }
  if (selection.transcript && sections.transcript) {
    parts.push(`## ${headings.transcript}\n\n${sections.transcript}`);
  }
  return parts.join("\n\n");
}

export function generatedSectionSelection(
  body: string,
  sections: CapturedSections,
): GeneratedSectionSelection | undefined {
  const choices: GeneratedSectionSelection[] = [
    { description: Boolean(sections.description), transcript: Boolean(sections.transcript) },
    { description: Boolean(sections.description), transcript: false },
    { description: false, transcript: Boolean(sections.transcript) },
    { description: false, transcript: false },
  ];
  const headings = [
    { description: copy.de.description, transcript: copy.de.transcript },
    { description: copy.en.description, transcript: copy.en.transcript },
  ];
  return choices.find((selection) =>
    headings.some((labels) => composedSections(sections, selection, labels) === body),
  );
}

export function captureDiagnosticMessages(
  diagnostics: CaptureDiagnostic[] | undefined,
  text: Copy,
): string[] {
  const messages: Record<CaptureDiagnostic["code"], string> = {
    metadata_unavailable: text.metadataUnavailable,
    article_fallback: text.articleFallback,
    main_content_unavailable: text.mainContentUnavailable,
    selection_unavailable: text.selectionEmpty,
    youtube_transcript_unavailable: text.transcriptUnavailable,
    youtube_transcript_failed: text.transcriptUnavailable,
  };
  return [
    ...new Set((diagnostics || []).map((diagnostic) => messages[diagnostic.code]).filter(Boolean)),
  ];
}
