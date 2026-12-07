import { type Catalog, type Journey, SURFACES, type Surface } from "./catalog.ts";

const SURFACE_TITLES: Readonly<Record<Surface, string>> = {
  desktop: "Desktop",
  cli: "CLI",
  clipper: "Web Clipper",
  mcp: "MCP",
  http: "Engine HTTP API",
  cockpit: "Cockpit",
  channels: "Messaging channels",
};

const STATUS_TEXT: Readonly<Record<Journey["status"], string>> = {
  automated: "automated",
  "spec-only": "spec only, waiting for a harness",
  "known-failing": "automated, known to fail",
  blocked: "blocked",
};

const clean = (value: string | undefined): string => (value ?? "").replace(/\s+/g, " ").trim();

function renderJourney(journey: Journey): string {
  const criteria = journey.criteria?.length
    ? journey.criteria
    : [journey.expected ?? journey.goal ?? "No criteria yet"];
  const lines = [
    `# ${journey.id}`,
    "",
    `${SURFACE_TITLES[journey.surface]} journey. Generated from \`qa/journeys/catalog.json\`; edit the catalog, not this file.`,
    "",
  ];
  if (journey.goal) lines.push(`**Goal:** ${clean(journey.goal)}  `);
  if (journey.persona) lines.push(`**Who:** ${clean(journey.persona)}  `);
  if (journey.given) lines.push(`**Given:** ${clean(journey.given)}  `);
  if (journey.action) lines.push(`**When:** ${clean(journey.action)}  `);
  if (journey.channel) lines.push(`**Read back through:** ${clean(journey.channel)}  `);
  const status = `**Status:** ${STATUS_TEXT[journey.status]}${journey.suite ? ` · suite \`${journey.suite}\`` : ""}${
    journey.issue
      ? ` · [#${journey.issue}](https://github.com/MikeBild/subkit/issues/${journey.issue})`
      : ""
  }${journey.reason ? ` · ${clean(journey.reason)}` : ""}`;
  lines.push(status, "", "**Then (acceptance criteria):**", "");
  for (const [index, criterion] of criteria.entries())
    lines.push(`${index + 1}. ${clean(criterion)}`);
  if (journey.source)
    lines.push("", `Harness: [\`${journey.source.path}\`](../../../${journey.source.path})`);
  return `${lines.join("\n")}\n`;
}

const STATUS_SHORT: Readonly<Record<Journey["status"], string>> = {
  automated: "automated",
  "spec-only": "spec only",
  "known-failing": "known failing",
  blocked: "blocked",
};

export function renderSpecs(catalog: Catalog): ReadonlyMap<string, string> {
  const files = new Map<string, string>();
  const rows: string[] = [];
  for (const surface of SURFACES) {
    const journeys = catalog.journeys.filter((journey) => journey.surface === surface);
    const automated = journeys.filter(
      (journey) => journey.status === "automated" || journey.status === "known-failing",
    );
    rows.push(
      `| [${SURFACE_TITLES[surface]}](${surface}/README.md) | ${journeys.length} | ${automated.length} | ${journeys.length - automated.length} |`,
    );
    for (const journey of journeys)
      files.set(`${surface}/${journey.id}.md`, renderJourney(journey));
    files.set(
      `${surface}/README.md`,
      [
        `# ${SURFACE_TITLES[surface]} journeys`,
        "",
        `${journeys.length} journeys, ${automated.length} automated. Generated from \`qa/journeys/catalog.json\`.`,
        "",
        "| Journey | Goal | Status |",
        "|---|---|---|",
        ...journeys.map(
          (journey) =>
            `| [${journey.id}](${journey.id}.md) | ${clean(journey.goal).replace(/\\/g, "\\\\").replace(/\|/g, "\\|")} | ${STATUS_SHORT[journey.status]} |`,
        ),
        "",
      ].join("\n"),
    );
  }
  files.set(
    "README.md",
    [
      "# SubKit end-user journeys",
      "",
      "Each journey is one user goal on a shipped surface, with acceptance criteria and an independent readback.",
      "The runner in `qa/runner` executes the automated ones every night against `main` and for every release.",
      "A failure becomes an issue labelled `found-by-qa` with the evidence attached.",
      "",
      "| Surface | Journeys | Automated | Spec only |",
      "|---|---:|---:|---:|",
      ...rows,
      "",
    ].join("\n"),
  );
  return files;
}
