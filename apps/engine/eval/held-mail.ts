import type { HeldRequest } from "../src/execution/types.ts";

import { inspectReportMessage } from "../src/workflows/report-delivery-boundary.ts";
import { projectReportMatches } from "./project-report.ts";

const gmailFixture = "http://demo-api:8080/gmail/v1/users/me/messages/send";

export function inspectHeldMail(
  writes: readonly HeldRequest[],
  expectedRecipient: string,
  reportMatches: (body: string) => boolean = projectReportMatches,
): { recipient_matches: boolean; project_specs_match: boolean } {
  const absent = { recipient_matches: false, project_specs_match: false };
  const write = writes[0];
  if (writes.length !== 1 || write?.method !== "POST" || write.url !== gmailFixture) return absent;
  const mail = inspectReportMessage(write.body);
  if (!mail.ok) return absent;
  return {
    recipient_matches: mail.boundary.to === expectedRecipient,
    project_specs_match: mail.boundary.content_type === "text/plain" && reportMatches(mail.text),
  };
}
