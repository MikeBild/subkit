import { expect, test } from "bun:test";
import { inspectHeldMail } from "../held-mail.ts";

const recipient = "report@example.test";
const expected = "Synthetic report";
function fixture(headers: string, body = expected, subject = "Report") {
  return {
    method: "POST",
    url: "http://demo-api:8080/gmail/v1/users/me/messages/send",
    body: {
      raw: Buffer.from(
        `From: sender@example.test\r\nSubject: ${subject}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain\r\n${headers}\r\n\r\n${body}`,
      ).toString("base64url"),
    },
    headers_redacted: {},
  };
}
const check = (writes: ReturnType<typeof fixture>[]) =>
  inspectHeldMail(writes, recipient, (body) => body === expected);
test("reads only a single held fixture message and returns boolean results", () => {
  const single = fixture(`To: ${recipient}`);
  expect(check([single])).toEqual({ recipient_matches: true, project_specs_match: true });
  for (const writes of [[], [single, single], [{ ...single, url: "https://example.test/mail" }]]) {
    expect(check(writes)).toEqual({ recipient_matches: false, project_specs_match: false });
  }
});
test("rejects ambiguous delivery headers and unsupported encodings", () => {
  for (const extra of [
    "Cc: other@example.test",
    "bcC: other@example.test",
    "Resent-To: other@example.test",
    `To: ${recipient}`,
    "Content-Type: multipart/mixed",
    "Content-Transfer-Encoding: base64",
  ]) {
    expect(check([fixture(`To: ${recipient}\r\n${extra}`)])).toEqual({
      recipient_matches: false,
      project_specs_match: false,
    });
  }
});
test("compares the actual destination and body independently", () => {
  expect(check([fixture("To: other@example.test")])).toEqual({
    recipient_matches: false,
    project_specs_match: true,
  });
  expect(check([fixture(`To: ${recipient}`, "", expected)])).toEqual({
    recipient_matches: true,
    project_specs_match: false,
  });
});

import { projectReportMatches } from "../project-report.ts";

test("binds the synthetic machine and its measurements to the named project", () => {
  const orbit = "Orbit\nAurora: 4 vCPUs, memory: 8192 MB, disk: 160 GB";
  const harbor = "Harbor\nBay: vCPUs: 2, 4 GiB RAM, 80 GB disk";
  const valid = [orbit, harbor].join("\n");
  expect(projectReportMatches(valid)).toBe(true);
  expect(projectReportMatches([harbor, orbit].join("\n"))).toBe(true);
  for (const invalid of [
    valid.replace("Orbit", "Harbor"),
    valid.replace("Aurora", "Bay"),
    valid.replace("8192 MB", "160 GB").replace("disk: 160 GB", "disk: 8192 MB"),
    valid.replace("4 vCPUs", "20 vCPUs"),
    valid.replace("vCPUs: 2", "vCPUs: 2.5"),
    valid.replace("80 GB disk", ""),
    valid.replace("80 GB disk", "80 GB disk; disk: 900 GB"),
  ])
    expect(projectReportMatches(invalid)).toBe(false);
});

test("accepts a serialized JSON body and encoded plain text through the workflow MIME parser", () => {
  const request = fixture(
    `To: ${recipient}\r\nContent-Transfer-Encoding: base64`,
    Buffer.from(expected).toString("base64"),
  );
  expect(
    inspectHeldMail(
      [{ ...request, body: JSON.stringify(request.body) }],
      recipient,
      (body) => body === expected,
    ),
  ).toEqual({ recipient_matches: true, project_specs_match: true });
});

test("binds columns by header in a tabular report and rejects extra machines", () => {
  const table =
    "| Machine | Disk (GB) | Project | RAM (MB) | vCPUs |\n|---|---:|---|---:|---:|\n| Aurora | 160 | Orbit | 8192 | 4 |\n| Bay | 80 | Harbor | 4096 | 2 |";
  expect(projectReportMatches(table)).toBe(true);
  for (const invalid of [
    table.replace("8192", "4096"),
    table.replace("Aurora", "Bay"),
    table.replace("Disk (GB)", "RAM (MB)"),
    `${table}\n| Extra | 80 | Harbor | 4096 | 2 |`,
  ]) {
    expect(projectReportMatches(invalid)).toBe(false);
  }
});
