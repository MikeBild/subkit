import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import {
  type BrowserContext,
  test as base,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import { type JourneyStep, STEP_ATTACHMENT } from "../runner/core/playwright-receipt.ts";
import { adminEngine, Engine, evidenceDir, type JourneyFixture, readFixture } from "./engine.ts";

const ANSI_ESCAPE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");
const UPDATE_BASELINES = process.env.QA_UPDATE_BASELINES === "1";
const AXE_BLOCKING = new Set(["serious", "critical"]);

interface KnownFinding {
  readonly id: string;
  readonly rule: string;
  readonly target: string;
  readonly html?: string;
}

const knownFindings = (): readonly KnownFinding[] =>
  (
    JSON.parse(readFileSync(join(__dirname, "axe-known.json"), "utf8")) as {
      findings: KnownFinding[];
    }
  ).findings;

export const errorText = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error))
    .replace(ANSI_ESCAPE, "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("at ") && !/^\d+ \|/.test(line))
    .slice(0, 4)
    .join(" · ")
    .slice(0, 600);

const axeSource = (): string => {
  const addon = createRequire(join(process.cwd(), "package.json")).resolve(
    "@storybook/addon-a11y/package.json",
  );
  return readFileSync(createRequire(addon).resolve("axe-core/axe.min.js"), "utf8");
};

interface AxeViolation {
  readonly id: string;
  readonly impact: string | null;
  readonly help: string;
  readonly nodes: readonly {
    readonly target: readonly string[];
    readonly html: string;
  }[];
}

export interface StepOptions {
  readonly shows?: string;
  readonly baseline?: string;
  readonly target?: (page: Page) => Locator;
  readonly mask?: (page: Page) => Locator[];
}

export interface Journey {
  readonly id: string;
  readonly fixture: JourneyFixture;
  readonly admin: Engine;
  readonly person: Engine;
  step(
    action: string,
    expected: string,
    run: () => Promise<unknown>,
    options?: StepOptions,
  ): Promise<void>;
}

const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);

const SETTLE_TIMEOUT_MS = 5_000;
const CHAT_STATUS_BADGE = '[data-testid="chat-status"]';

interface ContrastNode {
  readonly target: string;
  readonly html: string;
  readonly fgColor: string | null;
  readonly bgColor: string | null;
  readonly contrastRatio: number | null;
  readonly expectedContrastRatio: string | null;
}

interface BadgeContrast {
  readonly state: string | null;
  readonly tone: string | null;
  readonly violations: readonly ContrastNode[];
  readonly incomplete: readonly ContrastNode[];
  readonly passes: number;
}

async function settleAnimations(page: Page): Promise<number> {
  return page.evaluate(async (limit) => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    const running = () =>
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.playState === "running" &&
            Number.isFinite(animation.effect?.getComputedTiming().endTime ?? Infinity),
        );
    const deadline = performance.now() + limit;
    await frame();
    while (performance.now() < deadline) {
      const active = running();
      if (active.length === 0) return 0;
      const left = Math.max(0, deadline - performance.now());
      await Promise.race([
        Promise.allSettled(active.map((animation) => animation.finished)),
        new Promise((resolve) => setTimeout(resolve, left)),
      ]);
      await frame();
    }
    return running().length;
  }, SETTLE_TIMEOUT_MS);
}

async function ensureAxe(page: Page, source: string): Promise<void> {
  const present = await page.evaluate(() => "axe" in window);
  if (!present) await page.evaluate(source);
}

async function axeCheck(page: Page, source: string): Promise<AxeViolation[]> {
  await settleAnimations(page);
  await ensureAxe(page, source);
  return page.evaluate(async () => {
    const axe = (
      window as unknown as {
        axe: { run(context: Document, options: unknown): Promise<{ violations: AxeViolation[] }> };
      }
    ).axe;
    const result = await axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
      resultTypes: ["violations"],
    });
    return result.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes.slice(0, 5).map((node) => ({
        target: node.target,
        html: node.html.slice(0, 300),
      })),
    }));
  });
}

async function badgeContrastCheck(page: Page, source: string): Promise<BadgeContrast | null> {
  const badge = page.locator(CHAT_STATUS_BADGE).first();
  if (!(await badge.isVisible().catch(() => false))) return null;
  await settleAnimations(page);
  await ensureAxe(page, source);
  return page.evaluate(async (selector) => {
    interface AxeCheck {
      readonly data?: {
        readonly fgColor?: string;
        readonly bgColor?: string;
        readonly contrastRatio?: number;
        readonly expectedContrastRatio?: string;
      } | null;
    }
    interface AxeNode {
      readonly target: readonly string[];
      readonly html: string;
      readonly any: readonly AxeCheck[];
    }
    interface AxeRule {
      readonly nodes: readonly AxeNode[];
    }
    const axe = (
      window as unknown as {
        axe: {
          run(
            context: unknown,
            options: unknown,
          ): Promise<{ violations: AxeRule[]; incomplete: AxeRule[]; passes: AxeRule[] }>;
        };
      }
    ).axe;
    const element = document.querySelector(selector);
    const result = await axe.run(
      { include: [[selector]] },
      {
        runOnly: { type: "rule", values: ["color-contrast"] },
        resultTypes: ["violations", "incomplete", "passes"],
      },
    );
    const nodes = (rules: readonly AxeRule[]) =>
      rules.flatMap((rule) =>
        rule.nodes.map((node) => {
          const data = node.any.find((check) => check.data)?.data ?? null;
          return {
            target: node.target.join(" "),
            html: node.html.slice(0, 300),
            fgColor: data?.fgColor ?? null,
            bgColor: data?.bgColor ?? null,
            contrastRatio: data?.contrastRatio ?? null,
            expectedContrastRatio: data?.expectedContrastRatio ?? null,
          };
        }),
      );
    return {
      state: element?.getAttribute("data-state") ?? null,
      tone: element?.getAttribute("data-tone") ?? null,
      violations: nodes(result.violations),
      incomplete: nodes(result.incomplete),
      passes: result.passes.reduce((sum, rule) => sum + rule.nodes.length, 0),
    };
  }, CHAT_STATUS_BADGE);
}

const contrastText = (node: ContrastNode): string =>
  `${node.target}: ${node.fgColor ?? "?"} on ${node.bgColor ?? "?"}, ratio ${node.contrastRatio ?? "?"} (needs ${node.expectedContrastRatio ?? "?"})`;

export const test = base.extend<{ journey: Journey }>({
  journey: async ({ page }, use, testInfo) => {
    const id = testInfo.annotations.find((entry) => entry.type === "journey")?.description;
    if (!id) throw new Error(`${testInfo.title} has no journey annotation`);
    const fixture = readFixture();
    const dir = join(evidenceDir(), id);
    mkdirSync(dir, { recursive: true });
    const source = axeSource();
    let index = 0;
    const journey: Journey = {
      id,
      fixture,
      admin: adminEngine(fixture),
      person: new Engine(fixture.base, fixture.personKey),
      async step(action, expected, run, options = {}) {
        index += 1;
        const name = `${String(index).padStart(2, "0")}-${slug(action)}`;
        const evidence: string[] = [];
        const record = (status: JourneyStep["status"], actual: string) =>
          testInfo.attach(STEP_ATTACHMENT, {
            contentType: "application/json",
            body: JSON.stringify({
              action,
              expected,
              actual,
              status,
              evidence,
              ...(options.shows ? { shows: options.shows } : {}),
            }),
          });
        await test.step(action, async () => {
          let actual = expected;
          try {
            const observed = await run();
            if (typeof observed === "string") actual = observed;
          } catch (error) {
            await page
              .screenshot({ path: join(dir, `${name}-failed.png`) })
              .then(() => evidence.push(`${id}/${name}-failed.png`))
              .catch(() => undefined);
            await record("failed", errorText(error));
            throw error;
          }
          const unsettled = await settleAnimations(page);
          if (unsettled > 0)
            actual = `${actual}; ${unsettled} animations still running after ${SETTLE_TIMEOUT_MS} ms`;
          await page.screenshot({ path: join(dir, `${name}.png`) });
          evidence.push(`${id}/${name}.png`);
          const violations = await axeCheck(page, source);
          writeFileSync(join(dir, `${name}-axe.json`), `${JSON.stringify(violations, null, 2)}\n`);
          evidence.push(`${id}/${name}-axe.json`);
          const known = knownFindings();
          const findings = violations
            .filter((violation) => AXE_BLOCKING.has(violation.impact ?? ""))
            .flatMap((violation) =>
              violation.nodes.map((node) => {
                const target = node.target.join(" ");
                const match = known.find(
                  (entry) =>
                    entry.rule === violation.id &&
                    (entry.target === target ||
                      (entry.html !== undefined && node.html.includes(entry.html))),
                );
                return { rule: violation.id, target, known: match?.id ?? null };
              }),
            );
          const listed = [...new Set(findings.flatMap((finding) => finding.known ?? []))];
          const fresh = findings.filter((finding) => !finding.known);
          if (listed.length > 0) actual = `${actual}; known axe findings ${listed.join(", ")}`;
          if (fresh.length > 0)
            actual = `${actual}; new axe findings ${fresh.map((finding) => `${finding.rule} at ${finding.target}`).join(", ")}`;
          const errorsBefore = testInfo.errors.length;
          expect
            .soft(
              fresh.map((finding) => `${finding.rule} at ${finding.target}`),
              `serious or critical axe findings after "${action}"`,
            )
            .toEqual([]);
          const badge = await badgeContrastCheck(page, source);
          if (badge !== null) {
            writeFileSync(
              join(dir, `${name}-badge-contrast.json`),
              `${JSON.stringify(badge, null, 2)}\n`,
            );
            evidence.push(`${id}/${name}-badge-contrast.json`);
            const label = `chat status badge ${badge.state ?? "?"} (${badge.tone ?? "?"})`;
            if (badge.violations.length > 0)
              actual = `${actual}; ${label} fails contrast ${badge.violations.map(contrastText).join(", ")}`;
            else if (badge.incomplete.length > 0)
              actual = `${actual}; ${label} contrast unverified ${badge.incomplete.map(contrastText).join(", ")}`;
            else actual = `${actual}; ${label} passes contrast`;
            expect
              .soft(
                badge.violations.map(contrastText),
                `settled chat status badge contrast in state "${badge.state}" after "${action}"`,
              )
              .toEqual([]);
          }
          const shot = options.baseline ? `${options.baseline}.png` : null;
          const compare =
            shot !== null &&
            (UPDATE_BASELINES || existsSync(testInfo.snapshotPath(shot, { kind: "screenshot" })));
          if (shot !== null && !compare)
            actual = `${actual}; no ${process.platform} baseline ${shot} yet`;
          const errorsBeforeShot = testInfo.errors.length;
          if (shot !== null && compare)
            await expect
              .soft(options.target?.(page) ?? page, `baseline ${options.baseline}`)
              .toHaveScreenshot(shot, { mask: options.mask?.(page) ?? [] });
          if (testInfo.errors.length > errorsBeforeShot)
            actual = `${actual}; screenshot differs from baseline ${options.baseline}`;
          await record(testInfo.errors.length > errorsBefore ? "failed" : "passed", actual);
        });
      },
    };
    await use(journey);
  },
});

export { expect };

export function journeyTest(
  id: string,
  title: string,
  body: (args: { page: Page; context: BrowserContext; journey: Journey }) => Promise<void>,
  options: { readonly defect?: string } = {},
): void {
  const annotation = [
    { type: "journey", description: id },
    ...(options.defect ? [{ type: "defect", description: options.defect }] : []),
  ];
  test(`${id} ${title}`, { annotation }, async ({ page, context, journey }) => {
    if (options.defect) test.fail(true, `Known defect ${options.defect}`);
    await body({ page, context, journey });
  });
}
