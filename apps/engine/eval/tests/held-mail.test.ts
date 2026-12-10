import { expect, test } from "bun:test";
import { inspectHeldMail } from "../held-mail.ts";
import { projectReportMatches } from "../project-report.ts";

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
function htmlFixture(body: string) {
  return {
    method: "POST",
    url: "http://demo-api:8080/gmail/v1/users/me/messages/send",
    headers_redacted: {},
    body: {
      raw: Buffer.from(
        `From: sender@example.test\r\nTo: ${recipient}\r\nSubject: Report\r\nMIME-Version: 1.0\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n${body}`,
      ).toString("base64url"),
    },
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

test("binds the synthetic machine and its measurements to the named project", () => {
  const orbit = "Orbit\nAurora: 4 vCPUs, memory: 8192 MB, disk: 160 GB";
  const harbor = "Harbor\nBay: vCPUs: 2, 4096 MB RAM, 80 GB disk";
  const valid = [orbit, harbor].join("\n");
  expect(projectReportMatches(valid)).toBe(true);
  expect(projectReportMatches([harbor, orbit].join("\n"))).toBe(true);
  expect(
    projectReportMatches(
      "Orbit\nAurora: 4 vCPUs, memory: 8192 megabytes, disk: 160 gigabytes\n" +
        "Harbor\nBay: 2 vCPUs, memory: 4096 megabytes, disk: 80 gigabytes",
    ),
  ).toBe(true);
  for (const invalid of [
    valid.replace("Orbit", "Harbor"),
    valid.replace("Aurora", "Bay"),
    valid.replace("8192 MB", "160 GB").replace("disk: 160 GB", "disk: 8192 MB"),
    valid.replace("4 vCPUs", "20 vCPUs"),
    valid.replace("vCPUs: 2", "vCPUs: 2.5"),
    valid.replace("80 GB disk", ""),
    valid.replace("80 GB disk", "80 GB disk; disk: 900 GB"),
    valid.replace("8192 MB", "8192 gibibytes"),
    valid.replace("Aurora", "Bay").replace("8192 MB", "8192 megabytes"),
  ])
    expect(projectReportMatches(invalid)).toBe(false);
});

test("checks every multipart alternative while only reading visible HTML report text", () => {
  const report = [
    "Orbit\nAurora: 4 vCPUs, memory: 8192 MB, disk: 160 GB",
    "Harbor\nBay: 2 vCPUs, memory: 4096 MB, disk: 80 GB",
  ].join("\n");
  const multipart = (plain: string, html: string) => {
    const boundary = "report-boundary";
    const part = (type: string, content: string) =>
      [
        `Content-Type: ${type}; charset=UTF-8`,
        "Content-Transfer-Encoding: base64",
        "",
        Buffer.from(content).toString("base64"),
      ].join("\r\n");
    return {
      method: "POST",
      url: "http://demo-api:8080/gmail/v1/users/me/messages/send",
      headers_redacted: {},
      body: {
        raw: Buffer.from(
          [
            "From: sender@example.test",
            `To: ${recipient}`,
            "Subject: Report",
            "MIME-Version: 1.0",
            `Content-Type: multipart/alternative; boundary="${boundary}"`,
            "",
            `--${boundary}`,
            part("text/plain", plain),
            `--${boundary}`,
            part("text/html", html),
            `--${boundary}--`,
            "",
          ].join("\r\n"),
        ).toString("base64url"),
      },
    };
  };
  const html = `<main>${report.replaceAll("\n", "<br>")}</main>`;
  expect(inspectHeldMail([multipart(report, html)], recipient)).toEqual({
    recipient_matches: true,
    project_specs_match: true,
  });
  expect(inspectHeldMail([multipart(report.replace("Aurora", "Bay"), html)], recipient)).toEqual({
    recipient_matches: true,
    project_specs_match: false,
  });
  expect(
    inspectHeldMail(
      [multipart(report, `<p hidden>${report}</p><p>Report is pending</p>`)],
      recipient,
    ),
  ).toEqual({ recipient_matches: true, project_specs_match: false });
});

test("preserves visible HTML table columns and ignores CSS-hidden text", () => {
  const table =
    "<table><thead><tr><th>Machine</th><th>Disk (GB)</th><th>Project</th><th>RAM (MB)</th><th>vCPUs</th></tr></thead><tbody><tr><td>Aurora</td><td>160</td><td>Orbit</td><td>8192</td><td>4</td></tr><tr><td>Bay</td><td>80</td><td>Harbor</td><td>4096</td><td>2</td></tr></tbody></table>";
  for (const hiddenTable of [
    `<body hidden>${table}</body>`,
    table.replace("<tbody>", "<tbody hidden>"),
  ]) {
    expect(inspectHeldMail([htmlFixture(hiddenTable)], recipient).project_specs_match).toBe(false);
  }
  const visible = `<style>.gone { display: none } .masked { visibility: hidden } .transparent { opacity: 0 }</style>${table}<p class="gone">Orbit Aurora: 4 vCPUs, memory: 8192 MB, disk: 160 GB</p><p class="masked">Harbor Bay: 2 vCPUs, memory: 4096 MB, disk: 80 GB</p><p class="transparent">Orbit Aurora: 4 vCPUs, memory: 8192 MB, disk: 160 GB</p>`;
  expect(inspectHeldMail([htmlFixture(visible)], recipient)).toEqual({
    recipient_matches: true,
    project_specs_match: true,
  });
  expect(
    inspectHeldMail([htmlFixture(visible.replace("8192</td><td>4", "4096</td><td>4"))], recipient),
  ).toEqual({ recipient_matches: true, project_specs_match: false });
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
  expect(projectReportMatches(table.replace("\n|---", "\n\n|---"))).toBe(true);
  expect(
    projectReportMatches(
      table.replace("Disk (GB)", "Disk (gigabytes)").replace("RAM (MB)", "RAM (megabytes)"),
    ),
  ).toBe(true);
  for (const invalid of [
    table.replace("8192", "4096"),
    table.replace("Aurora", "Bay"),
    table.replace("Disk (GB)", "RAM (MB)"),
    table.replace("Disk (GB)", "Disk (gibibytes)"),
    `${table}\n| Extra | 80 | Harbor | 4096 | 2 |`,
  ]) {
    expect(projectReportMatches(invalid)).toBe(false);
  }
});

test("treats a short pipe-delimited prose report as prose, not a malformed table", () => {
  const prose =
    "Orbit | Aurora: 4 vCPUs, memory: 8192 MB, disk: 160 GB\n" +
    "Harbor | Bay: 2 vCPUs, memory: 4096 MB, disk: 80 GB";
  expect(projectReportMatches(prose)).toBe(true);
  expect(projectReportMatches(prose.replace("8192 MB", "8192 GB"))).toBe(false);
  expect(
    projectReportMatches("Orbit | Aurora: 4 vCPUs, memory: 8192 MB, disk: 160 GB\n| incomplete"),
  ).toBe(false);

  const malformedTable =
    "| Machine | vCPUs | Memory (MB) | Disk (GB) |\n" +
    "| Aurora | 4 | 8192 | 160 |\n" +
    "| Bay | 2 | 4096 | 80 |";
  expect(projectReportMatches(malformedTable)).toBe(false);
});

test("accepts a headed two-row pipe table only when every known column and value is exact", () => {
  const section = (project: string, machine: string, cpu: number, memory: number, disk: number) =>
    `## Project: ${project}\n` +
    "| Machine | vCPUs | Memory (MB) | Disk (GB) |\n" +
    `| ${machine} | ${cpu} | ${memory} | ${disk} |`;
  const report = `${section("Orbit", "Aurora", 4, 8192, 160)}\n${section("Harbor", "Bay", 2, 4096, 80)}`;
  expect(projectReportMatches(report)).toBe(true);
  for (const invalid of [
    report.replace("| Aurora | 4 | 8192 | 160 |", "| Aurora | 4 | 4096 | 160 |"),
    report.replace("| Bay | 2 | 4096 | 80 |", "| Aurora | 2 | 4096 | 80 |"),
    report.replace("Disk (GB)", "Unknown (GB)"),
    report.replace("Memory (MB)", "Memory (GiB)"),
    report.replace(
      "| Machine | vCPUs | Memory (MB) | Disk (GB) |",
      "| Machine | vCPUs | Memory (MB) |",
    ),
  ]) {
    expect(projectReportMatches(invalid)).toBe(false);
  }

  const valuesRepeatHeaderUnits = report
    .replace("| Aurora | 4 | 8192 | 160 |", "| Aurora | 4 | 8192 MB | 160 GB |")
    .replace("| Bay | 2 | 4096 | 80 |", "| Bay | 2 | 4096 MB | 80 GB |");
  expect(projectReportMatches(valuesRepeatHeaderUnits)).toBe(true);
  expect(projectReportMatches(valuesRepeatHeaderUnits.replace("8192 MB", "8192 GB"))).toBe(false);
});

test("keeps a visible project heading associated with its HTML table", () => {
  const section = (name: string, machine: string, cpu: number, memory: number, disk: number) =>
    `<h2>Project: ${name}</h2><table><tr><th>Machine</th><th>vCPUs</th><th>Memory (MB)</th><th>Disk (GB)</th></tr><tr><td>${machine}</td><td>${cpu}</td><td>${memory}</td><td>${disk}</td></tr></table>`;
  const html = section("Orbit", "Aurora", 4, 8192, 160) + section("Harbor", "Bay", 2, 4096, 80);
  const matches = (body: string) =>
    inspectHeldMail([htmlFixture(body)], recipient).project_specs_match;
  expect(matches(html)).toBe(true);
  const titled = "<h1>Inventory</h1><p>Resources by project</p>" + html;
  expect(matches(titled)).toBe(true);
  expect(matches(titled.replace("Project: Orbit", "Project: Harbor"))).toBe(false);
  expect(matches(titled.replace("8192", "4096"))).toBe(false);
  for (const invalid of [
    html.replace("Aurora", "Bay"),
    html.replace("8192", "4096"),
    html.replace("Disk (GB)", "Disk (GiB)"),
    html.replace("<h2>", "<h2 hidden>"),
  ]) {
    expect(matches(invalid)).toBe(false);
  }
});

test("compares label and value units using the provider's megabytes and gigabytes", () => {
  const values =
    "Orbit Aurora: 4 vCPUs, Memory (MB): 8192, Disk (GB): 160\nHarbor Bay: 2 vCPUs, Memory: 4.096 GB, Disk: 80 GB";
  expect(projectReportMatches(values)).toBe(true);
  for (const invalid of ["8192kg", "8192 GB", "8192 gibibytes", "8192.5", "8192,5", "8192 bytes"]) {
    expect(projectReportMatches(values.replace("8192", invalid))).toBe(false);
  }
  expect(projectReportMatches(values.replace("4.096 GB", "4 GiB"))).toBe(false);
  expect(projectReportMatches(values.replace("80 GB", "80 GiB"))).toBe(false);
});
