const projects = [
  { project: "orbit", machine: "aurora", cpu: 4, memory: 8192, disk: 160 },
  { project: "harbor", machine: "bay", cpu: 2, memory: 4096, disk: 80 },
];
const sizeUnit = "mib|mb|gib|gb|mebibytes?|megabytes?|gibibytes?|gigabytes?";
const bytesPerUnit: Record<string, number> = {
  mb: 1_000_000,
  gb: 1_000_000_000,
  mib: 1_048_576,
  gib: 1_073_741_824,
  mebibyte: 1_048_576,
  mebibytes: 1_048_576,
  megabyte: 1_000_000,
  megabytes: 1_000_000,
  gibibyte: 1_073_741_824,
  gibibytes: 1_073_741_824,
  gigabyte: 1_000_000_000,
  gigabytes: 1_000_000_000,
};

function measurements(text: string, label: string): number[] {
  const size = "(\\d+(?:\\.\\d+)?)";
  const unit = `(${sizeUnit})`;
  const field = `(?:${label})`;
  const pattern = new RegExp(
    `\\b${field}\\s*\\(${unit}\\)\\s*[:=]\\s*${size}\\b(?![.,]\\d|\\s*(?:bytes?|${sizeUnit})\\b)` +
      `|\\b${field}\\s*[:=]?\\s*${size}\\s*${unit}\\b` +
      `|\\b${size}\\s*${unit}\\s*(?:of\\s+)?${field}\\b`,
    "gi",
  );
  return Array.from(text.matchAll(pattern), (match) => {
    const value = Number(match[2] ?? match[3] ?? match[5]);
    const symbol = match[1] ?? match[4] ?? match[6] ?? "";
    return value * (bytesPerUnit[symbol] ?? Number.NaN);
  });
}

function tableRows(lines: string[], projectHeading: string | undefined): string | null {
  const cells = (line: string) =>
    line
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((cell) => cell.trim());
  const headerless = lines.length === 2;
  if (!headerless && lines.length < 3) return null;
  const header = cells(lines[0] ?? "");
  const separator = headerless ? null : cells(lines[1] ?? "");
  if (
    header.length !== (projectHeading ? 4 : 5) ||
    (!headerless &&
      (separator?.length !== header.length || !separator.every((cell) => /^:?-{3,}:?$/.test(cell))))
  )
    return null;
  const labels = header.map((cell) => cell.replace(new RegExp(`\\s*\\((?:${sizeUnit})\\)$`), ""));
  const project = labels.findIndex((label) => /^(?:project|projekt)$/.test(label));
  const machine = labels.findIndex((label) => /^(?:droplet|machine|maschine)$/.test(label));
  const cpu = labels.findIndex((label) => /^vcpus?$/.test(label));
  const memory = labels.findIndex((label) => /^(?:memory|ram|speicher)$/.test(label));
  const disk = labels.findIndex((label) => /^(?:disk|storage|festplatte)$/.test(label));
  if (
    (projectHeading ? project !== -1 : project === -1) ||
    [machine, cpu, memory, disk].includes(-1)
  )
    return null;
  const normalized: string[] = [];
  for (const row of lines.slice(headerless ? 1 : 2)) {
    const values = cells(row);
    if (values.length !== header.length) return null;
    const size = (column: number): string | null => {
      const value = values[column] ?? "";
      const headerUnit = header[column]?.match(new RegExp(`\\((${sizeUnit})\\)$`))?.[1];
      const ownUnit = value.match(new RegExp(`^(\\d+(?:\\.\\d+)?)\\s*(${sizeUnit})$`));
      if (!headerUnit) return value;
      if (!ownUnit) return `${value} ${headerUnit}`;
      if (bytesPerUnit[ownUnit[2]!] !== bytesPerUnit[headerUnit]) return null;
      return `${ownUnit[1]!} ${headerUnit}`;
    };
    if (
      !/^\d+$/.test(values[cpu] ?? "") ||
      ![size(memory), size(disk)].every(
        (value) =>
          value !== null && new RegExp(`^\\d+(?:\\.\\d+)?\\s*(?:${sizeUnit})$`).test(value),
      ) ||
      !projects.some((p) => p.project === (projectHeading ?? values[project])) ||
      !projects.some((p) => p.machine === values[machine])
    )
      return null;
    normalized.push(
      `${projectHeading ?? values[project]} ${values[machine]} vcpus: ${values[cpu]}, memory: ${size(memory)}, disk: ${size(disk)}`,
    );
  }
  return normalized.join("\n");
}

function tableReport(text: string): string | null {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const output: string[] = [];
  for (let i = 0; i < lines.length; ) {
    const line = lines[i++]!;
    if (!line.includes("|")) {
      output.push(line);
      continue;
    }
    const rows = [line];
    while (i < lines.length && lines[i]!.includes("|")) rows.push(lines[i++]!);
    const heading = output
      .at(-1)
      ?.match(/^(?:#{1,6}\s*)?(?:(?:project|projekt)\s*:?\s*)?(orbit|harbor)\s*:?$/)?.[1];
    if (rows.length < 3) {
      const normalized = rows.length === 2 ? tableRows(rows, heading) : null;
      if (normalized) {
        if (heading) output.pop();
        output.push(normalized);
        continue;
      }
      output.push(...rows);
      continue;
    }
    const normalized = tableRows(rows, heading);
    if (!normalized) return null;
    if (heading) output.pop();
    output.push(normalized);
  }
  return output.join("\n");
}

export function projectReportMatches(body: string): boolean {
  const plain = body.toLowerCase().replace(/[*_`]/g, "");
  const text = plain.includes("|") ? tableReport(plain) : plain;
  if (!text) return false;
  const mentions = [...text.matchAll(/\b(orbit|harbor)\b/g)];
  if (
    mentions.length !== projects.length ||
    new Set(mentions.map((m) => m[0])).size !== projects.length
  )
    return false;
  return mentions.every((mention, index) => {
    const expected = projects.find((entry) => entry.project === mention[0]);
    if (!expected) return false;
    const section = text.slice(mention.index, mentions[index + 1]?.index);
    const machines = [...section.matchAll(/\b(aurora|bay)\b/g)];
    if (machines.length !== 1 || machines[0]?.[0] !== expected.machine) return false;
    const cpu = [
      ...section.matchAll(/\bvcpus?\s*[:=]?\s*(\d+(?:\.\d+)?)\b|\b(\d+(?:\.\d+)?)\s*vcpus?\b/g),
    ];
    const memory = measurements(section, "memory|ram|speicher");
    const disk = measurements(section, "disk(?: space)?|storage|festplatte");
    return (
      cpu.length === 1 &&
      Number(cpu[0]?.[1] ?? cpu[0]?.[2]) === expected.cpu &&
      memory.length === 1 &&
      memory[0] === expected.memory * 1_000_000 &&
      disk.length === 1 &&
      disk[0] === expected.disk * 1_000_000_000
    );
  });
}
