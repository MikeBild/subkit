import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Journey, JourneyStatus } from "./catalog.ts";
import { checkFeatures, type FeatureTree, parseProofs, targetsOf } from "./feature-check.ts";
import { renderSpec } from "./grow.ts";
import {
  FEATURE_ID,
  NEXT_FREE_ID,
  OBSERVABLE,
  PLACEHOLDER,
  precheckSpec,
  QUOTED,
  REQUIRED_SECTIONS,
  unquoted,
  VAGUE,
} from "./spec-rules.ts";

const SOFAKIT = JSON.parse(
  readFileSync(join(import.meta.dir, "fixtures/sofakit-spec-rules.json"), "utf8"),
) as Record<string, string | string[]>;

const TARGET = "# UI target\n\n## Principles\n\n- One.\n\n## Chat\n\n- Two.\n";

function spec(id: string, criteria: readonly string[], target = "Principles; Chat"): string {
  return [
    `# ${id}: Sample feature`,
    "",
    "The goal of the sample.",
    "",
    `Target: ${target}`,
    "",
    "## User stories",
    "",
    "- As a workspace member I want a sample, so that the check has input.",
    "",
    "## Acceptance criteria",
    "",
    ...criteria.map((text, index) => `- AC-${index + 1}: ${text}`),
    "",
    "## Edge cases",
    "",
    "- An empty list shows the empty state.",
    "",
    "## Out of scope",
    "",
    "- Everything else.",
    "",
    "## Open questions",
    "",
    "- None.",
    "",
  ].join("\n");
}

const FILES: Readonly<Record<string, string>> = {
  "apps/a/card.test.ts": 'test("a click saves once", () => {});\n',
  "packages/ui/src/card.stories.tsx": "export const Default = {};\nexport const Open = {};\n",
};

function tree(
  specs: Readonly<Record<string, string | null>>,
  rows: readonly string[],
  overrides: Partial<FeatureTree> = {},
): FeatureTree {
  return {
    index: [
      "# Features",
      "",
      "Next free ID: UI-3",
      "",
      "| ID | Feature | Status | Folder |",
      "|---|---|---|---|",
      ...rows,
      "",
    ].join("\n"),
    folders: Object.keys(specs),
    specs: new Map(Object.entries(specs)),
    target: TARGET,
    journeys: new Map<string, JourneyStatus>([
      ["chat-first-04-typed-yes-answers-open-card", "known-failing"],
      ["chat-first-13-offline-feedback-queues-and-sends", "automated"],
    ]),
    read: (path) => FILES[path] ?? null,
    ...overrides,
  };
}

const PROVEN =
  "A click on the card shows the saved state. Proof: test apps/a/card.test.ts#a click saves once";
const row = (id: string, status: string, folder = `features/${id}-sample`) =>
  `| ${id} | Sample feature | ${status} | ${folder} |`;

describe("feature specs", () => {
  test("a valid built spec with proofs passes", () => {
    const report = checkFeatures(
      tree({ "UI-1-sample": spec("UI-1", [PROVEN]) }, [row("UI-1", "Built")]),
    );
    expect(report.problems).toEqual([]);
    expect(report).toMatchObject({ specs: 1, criteria: 1, proofs: 1 });
  });

  test("a spec with a missing section fails with the SoFaKit message", () => {
    const text = spec("UI-1", [PROVEN]).replace(/## Edge cases\n\n- [^\n]+\n\n/, "");
    const report = checkFeatures(tree({ "UI-1-sample": text }, [row("UI-1", "Built")]));
    expect(report.problems).toEqual([
      'features/UI-1-sample/spec.md: Section "Edge cases" is missing.',
    ]);
  });

  test("a built spec needs a proof for every criterion", () => {
    const criteria = [PROVEN, "The list shows 3 items after saving."];
    const built = checkFeatures(
      tree({ "UI-1-sample": spec("UI-1", criteria) }, [row("UI-1", "Built")]),
    );
    expect(built.problems).toEqual([
      'features/UI-1-sample/spec.md: AC-2 names no proof, but UI-1 is "Built"; add "Proof: test path".',
    ]);
    const ready = checkFeatures(
      tree({ "UI-1-sample": spec("UI-1", criteria) }, [row("UI-1", "Spec ready")]),
    );
    expect(ready.problems).toEqual([]);
  });

  test("every named proof must exist", () => {
    const criteria = [
      "The card shows the saved state. Proof: test apps/a/missing.test.ts",
      "The card shows the saved state. Proof: story packages/ui/src/card.stories.tsx#Closed",
      "The card shows the saved state. Proof: journey chat-first-99-unknown",
      "The card shows the saved state. Proof: test apps/a/card.test.ts#a click saves twice",
      "The card shows the saved state. Proof: story packages/ui/src/card.stories.tsx#Open; journey chat-first-04-typed-yes-answers-open-card",
      "The card shows the saved state. Proof: screenshot card.png",
    ];
    const report = checkFeatures(
      tree({ "UI-1-sample": spec("UI-1", criteria) }, [row("UI-1", "Spec ready")]),
    );
    const path = "features/UI-1-sample/spec.md";
    expect(report.problems).toEqual([
      `${path}: AC-1 test apps/a/missing.test.ts does not exist`,
      `${path}: AC-2 story packages/ui/src/card.stories.tsx exports no story Closed`,
      `${path}: AC-3 journey chat-first-99-unknown is not in qa/journeys/catalog.json`,
      `${path}: AC-4 test apps/a/card.test.ts has no test named "a click saves twice"`,
      `${path}: AC-6 cannot read the proof "screenshot card.png"; write test path, story path#Export or journey id, separated by ";"`,
    ]);
  });

  test("a built spec counts only automated journeys as proof", () => {
    const criteria = [
      "The dialog shows the queued notice. Proof: journey chat-first-13-offline-feedback-queues-and-sends",
      "The card shows the saved state. Proof: journey chat-first-04-typed-yes-answers-open-card",
    ];
    const report = checkFeatures(
      tree({ "UI-1-sample": spec("UI-1", criteria) }, [row("UI-1", "Built")]),
    );
    expect(report.problems).toEqual([
      'features/UI-1-sample/spec.md: AC-2 journey chat-first-04-typed-yes-answers-open-card is "known-failing", so it proves nothing for a "Built" spec yet',
    ]);
  });

  test("the claim before the proof must be observable on its own", () => {
    const claim =
      "Everything works as intended. Proof: journey chat-first-13-offline-feedback-queues-and-sends";
    expect(precheckSpec(spec("UI-1", [claim]))).toEqual([]);
    const report = checkFeatures(
      tree({ "UI-1-sample": spec("UI-1", [claim]) }, [row("UI-1", "Built")]),
    );
    expect(report.problems).toEqual([
      "features/UI-1-sample/spec.md: AC-1 has no observable result before its proof; say what the user sees or what the API returns.",
    ]);
  });

  test("proofs split into kind, reference and anchor", () => {
    expect(parseProofs("Saves once. Proof: test a.test.ts#saves once; journey j-1")).toEqual({
      claim: "Saves once.",
      proofs: [
        { kind: "test", ref: "a.test.ts", anchor: "saves once" },
        { kind: "journey", ref: "j-1" },
      ],
    });
    expect(parseProofs("Saves once.")).toEqual({ claim: "Saves once.", proofs: [] });
  });
});

describe("feature index", () => {
  test("the index matches the folders and the next free id", () => {
    const specs = {
      "UI-1-sample": spec("UI-1", [PROVEN]),
      "UI-2-orphan": spec("UI-2", [PROVEN]),
      "UI-4-gone": null,
    };
    const rows = [
      row("UI-1", "Built"),
      row("UI-1", "Done"),
      row("UI-4", "Shipped", "features/UI-4-gone"),
      row("UI-5", "Built", "features/UI-6-other"),
    ];
    const report = checkFeatures(
      tree(specs, rows, { index: tree(specs, rows).index?.replace("UI-3", "UI-4") ?? null }),
    );
    expect(report.problems).toEqual([
      "features/INDEX.md: UI-1 appears twice.",
      'features/INDEX.md: UI-4 has status "Shipped"; use one of Roadmap, Spec ready, In progress, Built, Done.',
      "features/INDEX.md: UI-5 points at features/UI-6-other, which does not start with UI-5-.",
      "features/INDEX.md: features/UI-6-other does not exist.",
      "features/INDEX.md: features/UI-2-orphan has no row.",
      "features/INDEX.md: Next free ID is UI-4, but UI-5 is taken; write UI-6.",
      "features/UI-4-gone/spec.md is missing.",
    ]);
  });

  test("a roadmap row needs no folder, other rows do, and one next free id line is required", () => {
    const rows = ["| UI-1 | Later | Roadmap | |", "| UI-2 | Soon | Spec ready | |"];
    const report = checkFeatures(
      tree({}, rows, {
        index: `# Features\n\nNext free ID: UI-3\nNext free ID: UI-4\n\n${rows.join("\n")}\n`,
      }),
    );
    expect(report.problems).toEqual([
      "features/INDEX.md: UI-2 needs its folder features/UI-2-slug.",
      'features/INDEX.md: write exactly one "Next free ID:" line, found 2.',
      'packages/ui/contract/TARGET.md: no spec names "Principles" in its Target line.',
      'packages/ui/contract/TARGET.md: no spec names "Chat" in its Target line.',
    ]);
  });
});

describe("target coverage", () => {
  test("every target screen is named by a spec", () => {
    const report = checkFeatures(
      tree({ "UI-1-sample": spec("UI-1", [PROVEN], "Chat; Settings") }, [row("UI-1", "Built")]),
    );
    expect(report.problems).toEqual([
      'features/UI-1-sample/spec.md: Target names "Settings", which is no section of packages/ui/contract/TARGET.md.',
      'packages/ui/contract/TARGET.md: no spec names "Principles" in its Target line.',
    ]);
    expect(
      targetsOf("# UI-1: A\n\nGoal.\n\nTarget: Collections: Inbox, Workflows, Agents; Chat\n"),
    ).toEqual(["Collections: Inbox, Workflows, Agents", "Chat"]);
    expect(targetsOf("# UI-1: A\n\nTarget:\n\nGoal.\n")).toEqual([]);
  });
});

describe("SoFaKit rules", () => {
  test("the mirrored rules match SoFaKit", () => {
    const own = (pattern: RegExp) =>
      pattern.source.replace(/\\u([0-9A-F]{4})/gi, (_, hex: string) =>
        String.fromCharCode(Number.parseInt(hex, 16)),
      );
    expect(FEATURE_ID.source).toBe(SOFAKIT.featureId as string);
    expect(own(PLACEHOLDER)).toBe(SOFAKIT.placeholder as string);
    expect(own(VAGUE)).toBe(SOFAKIT.vague as string);
    expect(own(OBSERVABLE)).toBe(SOFAKIT.observable as string);
    expect(own(QUOTED)).toBe(SOFAKIT.unquoted as string);
    expect(NEXT_FREE_ID.source).toBe(SOFAKIT.nextFreeId as string);
    const sections: readonly string[] = REQUIRED_SECTIONS;
    expect(sections).toEqual(SOFAKIT.requiredSections as string[]);
    expect(unquoted('Click "Fast checkout" and `quick`')).toBe("Click `` and ``");
    expect(VAGUE.flags).toBe("i");
    expect(OBSERVABLE.flags).toBe("i");
  });

  test("a grown journey spec passes the check", () => {
    const journey: Journey = {
      id: "s-one",
      surface: "cli",
      status: "spec-only",
      persona: "Operator",
      goal: "List the sources",
      criteria: ["The CLI prints 2 sources"],
    };
    expect(
      precheckSpec(renderSpec({ id: "QA-7", surface: "cli", journeys: [journey] }), "QA-7"),
    ).toEqual([]);
  });
});
