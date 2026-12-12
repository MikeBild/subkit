import type { ChatReferenceSeed } from "./links";
import { chatNewHref } from "./links";

export type PageSubjectType =
  | "workflow"
  | "connector"
  | "skill"
  | "knowledge_source"
  | "task"
  | "file";

export interface PageSubject {
  type: PageSubjectType;
  id: string;
}

const SUBJECT_ROUTES: Readonly<Record<string, PageSubjectType>> = {
  workflows: "workflow",
  connectors: "connector",
  skills: "skill",
  knowledge: "knowledge_source",
  tasks: "task",
  files: "file",
};

const FILE_ID = /^fid_[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const RECORD_ID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export function pageSubject(pathname: string): PageSubject | null {
  const [resource, id, ...rest] = pathname.split("/").filter(Boolean);
  if (!resource || !id || rest.length > 0) return null;
  const type = SUBJECT_ROUTES[resource];
  if (!type) return null;
  const valid = type === "file" ? FILE_ID.test(id) : RECORD_ID.test(id);
  return valid ? { type, id } : null;
}

export function dockVisible(pathname: string): boolean {
  return !(pathname === "/chat" || pathname.startsWith("/chat/"));
}

export function dockContextName(input: {
  pageTitle: string | null;
  navLabel: string | null;
}): string | null {
  const page = input.pageTitle?.trim();
  if (page) return page;
  const nav = input.navLabel?.trim();
  return nav ? nav : null;
}

const REFERENCE_TYPES: Partial<Record<PageSubjectType, ChatReferenceSeed["type"]>> = {
  workflow: "workflow",
  connector: "connector",
  skill: "skill",
  knowledge_source: "knowledge_source",
};

export function dockReference(subject: PageSubject | null): ChatReferenceSeed | null {
  const type = subject ? REFERENCE_TYPES[subject.type] : undefined;
  return subject && type ? { type, id: subject.id } : null;
}

export function dockHref(input: {
  text: string;
  subject: PageSubject | null;
  withContext: boolean;
}): string {
  const reference = input.withContext ? dockReference(input.subject) : null;
  return chatNewHref({
    prompt: input.text.trim() || null,
    send: true,
    references: reference ? [reference] : null,
    ...(input.withContext && input.subject?.type === "workflow"
      ? { workflowId: input.subject.id }
      : {}),
    ...(input.withContext && input.subject?.type === "connector"
      ? { connectorId: input.subject.id }
      : {}),
  });
}
