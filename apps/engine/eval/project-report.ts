const projects = [
  { project: "orbit", machine: "aurora", cpu: 4, memory: 8192, disk: 160 },
  { project: "harbor", machine: "bay", cpu: 2, memory: 4096, disk: 80 },
];

function measurements(text: string, label: string, unit: string): string[] {
  const pattern = new RegExp(
    `\\b(?:${label})\\s*[:=]?\\s*(\\d+(?:\\.\\d+)?)\\s*(${unit})\\b|\\b(\\d+(?:\\.\\d+)?)\\s*(${unit})\\s*(?:of\\s+)?(?:${label})\\b`,
    "gi",
  );
  return Array.from(
    text.matchAll(pattern),
    (match) => (match[1] ?? match[3] ?? "") + (match[2] ?? match[4] ?? ""),
  );
}

function tableReport(text: string): string | null {
  const lines = text.split(/\r?\n/).filter((line) => line.includes("|"));
  const cells = (line: string) =>
    line
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((cell) => cell.trim());
  if (lines.length !== projects.length + 2) return null;
  const header = cells(lines[0] ?? "");
  const separator = cells(lines[1] ?? "");
  if (
    header.length !== 5 ||
    separator.length !== 5 ||
    !separator.every((cell) => /^:?-{3,}:?$/.test(cell))
  )
    return null;
  const labels = header.map((cell) => cell.replace(/\s*\((?:mib|mb|gib|gb)\)$/, ""));
  const project = labels.findIndex((label) => /^(?:project|projekt)$/.test(label));
  const machine = labels.findIndex((label) => /^(?:droplet|machine|maschine)$/.test(label));
  const cpu = labels.findIndex((label) => /^vcpus?$/.test(label));
  const memory = labels.findIndex((label) => /^(?:memory|ram|speicher)$/.test(label));
  const disk = labels.findIndex((label) => /^(?:disk|storage|festplatte)$/.test(label));
  if ([project, machine, cpu, memory, disk].includes(-1)) return null;
  const normalized: string[] = [];
  for (const row of lines.slice(2)) {
    const values = cells(row);
    if (values.length !== header.length) return null;
    const size = (column: number) => {
      const value = values[column] ?? "";
      const unit = header[column]?.match(/\((mib|mb|gib|gb)\)$/)?.[1];
      return unit ? `${value} ${unit}` : value;
    };
    if (
      !/^\d+$/.test(values[cpu] ?? "") ||
      ![size(memory), size(disk)].every((value) =>
        /^\d+(?:\.\d+)?\s*(?:mib|mb|gib|gb)$/.test(value),
      ) ||
      !projects.some((p) => p.project === values[project]) ||
      !projects.some((p) => p.machine === values[machine])
    )
      return null;
    normalized.push(
      `${values[project]} ${values[machine]} vcpus: ${values[cpu]}, memory: ${size(memory)}, disk: ${size(disk)}`,
    );
  }
  return normalized.join("\n");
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
    const memory = measurements(section, "memory|ram|speicher", "mib|mb|gib|gb");
    const disk = measurements(section, "disk(?: space)?|storage|festplatte", "gib|gb");
    return (
      cpu.length === 1 &&
      Number(cpu[0]?.[1] ?? cpu[0]?.[2]) === expected.cpu &&
      memory.length === 1 &&
      [
        `${expected.memory}mb`,
        `${expected.memory}mib`,
        `${expected.memory / 1024}gb`,
        `${expected.memory / 1024}gib`,
      ].includes(memory[0] ?? "") &&
      disk.length === 1 &&
      [`${expected.disk}gb`, `${expected.disk}gib`].includes(disk[0] ?? "")
    );
  });
}
