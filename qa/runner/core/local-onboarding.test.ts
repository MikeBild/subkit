import { expect, test } from "bun:test";

// Exercise the emitted driver commands, including the shared helper used by
// device journeys. Native AX behavior is covered by local_onboarding_test.py.
test("ordinary desktop onboarding waits for the accessible Done button after owner Next", () => {
  const result = Bun.spawnSync([
    "python3",
    "-c",
    `import json, sys
sys.path.insert(0, 'qa/desktop/nightly')
import journeys
cases = [
  'desktop-user-confirms-stdio-connector-in-local-workspace',
  'desktop-operator-tests-local-http-and-https-connectors',
  'desktop-local-workspace-runs-engine-and-database-without-server',
]
phases = [journeys.by_id()[name].phases[0] for name in cases]
phases.append(journeys.local_workspace_setup('QA Owner'))
sequences = []
for phase in phases:
    owner = next(i for i, step in enumerate(phase) if step.get('any') == ['Your name'])
    done = next(i for i in range(owner, len(phase)) if phase[i].get('any') == ['Done'])
    sequences.append(phase[owner + 1:done + 1])
print(json.dumps(sequences))`,
  ]);
  expect(result.exitCode).toBe(0);
  const sequences = JSON.parse(result.stdout.toString());
  expect(sequences).toHaveLength(4);
  for (const sequence of sequences) {
    expect(sequence).toHaveLength(2);
    expect(sequence[0]).toMatchObject({ op: "press", any: ["Next"] });
    expect(sequence[1]).toMatchObject({
      op: "press",
      any: ["Done"],
      roles: ["AXButton"],
      ocr: false,
    });
    expect(sequence[1].timeout).toBeGreaterThanOrEqual(45);
    expect(sequence.some((step: { optional?: boolean }) => step.optional)).toBe(false);
  }
});

test("released desktop handoffs reach Settings and connector wizards but reject an unready Cockpit", () => {
  const result = Bun.spawnSync([
    "python3",
    "-m",
    "unittest",
    "discover",
    "-s",
    "qa/desktop/nightly",
    "-p",
    "local_cockpit_handoff_test.py",
  ]);
  expect(result.stderr.toString()).toContain("OK");
  expect(result.exitCode).toBe(0);
});

test("desktop completion observes Connectors and the stdio server tool name", () => {
  const result = Bun.spawnSync([
    "python3",
    "-m",
    "unittest",
    "discover",
    "-s",
    "qa/desktop/nightly",
    "-p",
    "local_completion_test.py",
  ]);
  expect(result.stderr.toString()).toContain("OK");
  expect(result.exitCode).toBe(0);
});
