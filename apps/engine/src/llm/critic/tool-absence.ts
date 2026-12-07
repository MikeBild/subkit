const NAMED_TOOL_NEGATIONS: ReadonlyArray<RegExp> = [
  /\b(?:is|are)\s+not\s+available\b/i,
  /\b(?:is|are)\s+not\s+(?:in|part\s+of)\s+(?:my|the|this|your)\s+(?:palette|toolset|available\s+tools?)\b/i,
  /\bI\s+(?:do\s+not|don['’]?t)\s+have\s+(?:access\s+to|the\s+ability\s+to\s+call)\b/i,
  /\bno\s+(?:such\s+)?(?:tool|tools)\s+(?:called\s+)?(?:are|is)?\s*available\b/i,
];

const CAPABILITY_NEGATIONS: ReadonlyArray<RegExp> = [
  /\bunavailable\b/i,
  /\bnot\s+(?:currently\s+|yet\s+)?available\b/i,
  /\bI\s+(?:do\s+not|don['’]?t)\s+have\s+(?:a|an|the|any)?\s*(?:tool|function|ability|access)\b/i,
  /\bno\s+(?:tool|function)\s+(?:for|to)\b/i,
  /(?<![\p{L}])nicht\s+(?:mehr\s+|direkt\s+)?verfügbar(?![\p{L}])/iu,
  /(?<![\p{L}])nicht\s+(?:mehr\s+)?zur\s+Verfügung(?![\p{L}])/iu,
  /(?<![\p{L}])(?:keinen|kein)\s+Zugriff\s+auf(?![\p{L}])/iu,
  /(?<![\p{L}])(?:keine|kein)\s+(?:Funktion|Werkzeug|Tool|Möglichkeit)(?![\p{L}])/iu,
  /(?<![\p{L}])fehlt\s+(?:mir\s+)?(?:hier\s+|gerade\s+)?(?:die|das|eine|ein)\s+(?:Funktion|Werkzeug|Tool|Möglichkeit)(?![\p{L}])/iu,
];

interface Capability {
  name: string;
  pattern: RegExp;
  tools: readonly string[];
}

const CONNECTOR_NOUN = String.raw`(?:connector|konnektor|verbindung)\w*`;

const CAPABILITIES: ReadonlyArray<Capability> = [
  {
    name: "connector creation",
    pattern: new RegExp(
      String.raw`(?:${CONNECTOR_NOUN}[^.!?\n]{0,60}(?:anleg|anzuleg|erstell|einricht|einzuricht|creat|set\s*up|setup|add)|(?:anleg|anlage|erstell|einricht|creat|set\s*up|setup|add)\w*[^.!?\n]{0,60}${CONNECTOR_NOUN})`,
      "iu",
    ),
    tools: [
      "start_connector_from_description",
      "start_connector_from_template",
      "probe_connector_draft",
      "save_connector_draft",
    ],
  },
  {
    name: "workflow activation",
    pattern: /(?:aktivier|activat|freischalt|in\s+produktion\s+(?:nehm|setz)|go\s+live)/iu,
    tools: ["review_workflow_automation"],
  },
  {
    name: "workflow run",
    pattern:
      /(?:workflow|version)[^.!?\n]{0,60}(?:ausführ|auszuführ|start|run|laufen)|(?:ausführ|run|start)\w*[^.!?\n]{0,60}workflow/iu,
    tools: ["run_workflow"],
  },
  {
    name: "workflow preview",
    pattern: /(?:dry[\s-]?run|probelauf|testlauf|vorschau|preview)/iu,
    tools: ["dry_run_workflow"],
  },
  {
    name: "workflow save",
    pattern: /(?:workflow|entwurf|draft)[^.!?\n]{0,60}(?:speicher|save)/iu,
    tools: ["save_workflow_draft"],
  },
];

const TOOL_TOKEN = /\b([a-z][a-z0-9_]{3,})\b/g;

const WINDOW = 200;

export interface FalseToolAbsence {
  tool: string;
  capability: string | null;
}

function sentenceAround(text: string, start: number, end: number): string {
  const before = text.slice(0, start);
  const from = Math.max(
    before.lastIndexOf(". "),
    before.lastIndexOf("! "),
    before.lastIndexOf("? "),
    before.lastIndexOf("\n"),
  );
  const rest = text.slice(end);
  const stop = rest.search(/[.!?](?:\s|$)|\n/);
  return text.slice(from + 1, stop === -1 ? text.length : end + stop);
}

function namedTool(text: string, palette: ReadonlySet<string>): string | null {
  for (const re of NAMED_TOOL_NEGATIONS) {
    const m = re.exec(text);
    if (!m) continue;
    const window = text.slice(
      Math.max(0, m.index - WINDOW),
      Math.min(text.length, m.index + m[0].length + WINDOW),
    );
    for (const tok of window.matchAll(TOOL_TOKEN)) {
      const name = tok[1]?.toLowerCase();
      if (name && palette.has(name)) return name;
    }
  }
  return null;
}

function deniedCapability(text: string, palette: ReadonlySet<string>): FalseToolAbsence | null {
  for (const re of CAPABILITY_NEGATIONS) {
    const global = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
    for (const m of text.matchAll(global)) {
      const sentence = sentenceAround(text, m.index ?? 0, (m.index ?? 0) + m[0].length);
      for (const tok of sentence.matchAll(TOOL_TOKEN)) {
        const name = tok[1]?.toLowerCase();
        if (name?.includes("_") && palette.has(name)) return { tool: name, capability: null };
      }
      for (const capability of CAPABILITIES) {
        if (!capability.pattern.test(sentence)) continue;
        const tool = capability.tools.find((name) => palette.has(name));
        if (tool) return { tool, capability: capability.name };
      }
    }
  }
  return null;
}

export function detectFalseToolAbsence(
  text: string | null | undefined,
  palette: ReadonlySet<string>,
): FalseToolAbsence | null {
  if (!text || palette.size === 0) return null;
  const tool = namedTool(text, palette);
  if (tool) return { tool, capability: null };
  return deniedCapability(text, palette);
}
