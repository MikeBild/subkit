import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  macAppPath,
  macSigningArgs,
  packagePlatform,
  packageSteps,
  parsePackageArgs,
} from "../../scripts/package.ts";
import { launchProblem } from "../../scripts/verify-mac-app.ts";
import { updateFeedProblem } from "./updates.ts";
import { compareVersions } from "./version.ts";

const app = join(import.meta.dir, "..", "..");
const repo = join(app, "..", "..");
const MAC = { platform: "darwin", arch: "arm64" };
const WINDOWS = { platform: "win32", arch: "x64" };

function read(path: string): string {
  return readFileSync(path, "utf8");
}

function versionOf(path: string): string {
  return (JSON.parse(read(path)) as { version: string }).version;
}

interface Step {
  name?: string;
  uses?: string;
  with?: Record<string, unknown>;
  run?: string;
  if?: string;
  env?: Record<string, string>;
}

interface Job {
  needs?: string | string[];
  if?: string;
  "continue-on-error"?: unknown;
  steps: Step[];
}

const workflowText = read(join(repo, ".github/workflows/desktop-release.yml"));
const workflow = Bun.YAML.parse(workflowText) as {
  on: Record<string, unknown>;
  jobs: Record<string, Job>;
};
const builder = Bun.YAML.parse(read(join(app, "electron-builder.yml"))) as {
  publish?: Record<string, unknown>;
  mac?: { notarize?: boolean };
};

describe("version coupling", () => {
  test("the app carries the version of the repository", () => {
    expect(versionOf(join(app, "package.json"))).toBe(versionOf(join(repo, "package.json")));
  });

  test("the bump script moves the app version with the repository version", () => {
    expect(read(join(repo, "scripts/bump-version.ts"))).toContain("apps/desktop/package.json");
  });

  test("the oldest app a server accepts by default is not newer than this app", () => {
    const schema = read(join(repo, "apps/engine/src/config/schema.ts"));
    const oldest = /DESKTOP_MIN_VERSION_DEFAULT = "(\d+\.\d+\.\d+)"/.exec(schema)?.[1];
    expect(oldest).toBeDefined();
    expect(compareVersions(versionOf(join(app, "package.json")), oldest ?? "")).not.toBe(-1);
  });
});

describe("update feed of the production build", () => {
  test("points at the releases of the repository and rolls out to everyone", () => {
    expect(updateFeedProblem(read(join(app, "electron-builder.yml")))).toBeNull();
    expect(builder.publish).toEqual({
      provider: "github",
      owner: "MikeBild",
      repo: "subkit",
      releaseType: "release",
      publishAutoUpdate: true,
    });
    expect(builder.mac?.notarize).toBe(true);
    expect(read(join(app, "electron-builder.yml"))).not.toContain("stagingPercentage");
    expect(read(join(app, "electron-builder.base.yml"))).toContain(
      "verifyUpdateCodeSignature: true",
    );
  });
});

describe("local-mode engine bundle", () => {
  const base = read(join(app, "electron-builder.base.yml"));
  const parsed = Bun.YAML.parse(base) as {
    mac: {
      target: { arch: string[] }[];
      signIgnore: string[];
      extraResources: { from: string; to: string; filter?: string[] }[];
    };
    win?: { extraResources?: unknown[] };
  };
  const local = parsed.mac.extraResources.filter((entry) => entry.to.startsWith("local/"));

  test("one build: every macOS app carries the engine and PostgreSQL, no other platform does", () => {
    expect(local.map((entry) => entry.to)).toEqual(["local/engine", "local/postgres"]);
    expect(parsed.win?.extraResources).toBeUndefined();
    expect(base.match(/engine-desktop/g)).toHaveLength(1);
  });

  test("macOS ships for Apple silicon only", () => {
    for (const target of parsed.mac.target) expect(target.arch).toEqual(["arm64"]);
  });

  test("PostgreSQL is added as signed beforehand, without entitlements", () => {
    const postgres = local[1];
    expect(postgres?.from).toMatch(/^resources\/postgres\/darwin-\$\{arch\}$/);
    expect(postgres?.filter).toEqual(["**/*", "!.bundle.json"]);
    expect(parsed.mac.signIgnore).toContain("/Contents/Resources/local/postgres/");
  });

  test("the engine of the packaged architecture is added", () => {
    expect(local[0]?.from).toMatch(/^\.\.\/\.\.\/dist\/engine-desktop\/mac\/\$\{arch\}\/engine$/);
  });

  test("there is no switch and no second builder config for local mode", () => {
    const scripts = (
      JSON.parse(read(join(app, "package.json"))) as { scripts: Record<string, string> }
    ).scripts;
    const packaging = read(join(app, "scripts/package.ts"));
    expect(scripts.package).toBe("bun run scripts/package.ts");
    for (const text of [JSON.stringify(scripts), packaging]) {
      expect(text).not.toContain("LOCAL_ENGINE");
      expect(text).not.toContain("local-engine.yml");
    }
  });

  test("one package command stages, builds and hands the rest to the builder", () => {
    const signed = { CSC_LINK: "certificate" };
    const run = (args: string[], host = MAC) =>
      packageSteps(parsePackageArgs(args), host, signed, () => false).map((step) =>
        step.argv.join(" "),
      );
    expect(run([])).toEqual([
      "bun scripts/fetch-agent-desktop.ts",
      "bun scripts/fetch-agent-browser.ts",
      "bun run build desktop-engine --target darwin-arm64",
      "bun scripts/fetch-postgres.ts --target darwin-arm64",
      "bun scripts/build.ts --production",
      "bun scripts/notices.ts",
      "bunx electron-builder --config electron-builder.yml",
      "bun scripts/verify-mac-app.ts release/mac-arm64/SubKit.app",
    ]);
    expect(run(["--prebuilt", "--mac", "--publish", "never"])).toEqual([
      "bun scripts/build.ts --production",
      "bun scripts/notices.ts",
      "bunx electron-builder --config electron-builder.yml --mac --publish never",
      "bun scripts/verify-mac-app.ts release/mac-arm64/SubKit.app",
    ]);
    expect(run(["--dev"]).slice(-4)).toEqual([
      "bun scripts/build.ts",
      "bun scripts/notices.ts",
      "bunx electron-builder --config electron-builder.dev.yml --dir",
      "bun scripts/verify-mac-app.ts release-dev/mac-arm64/SubKit Dev.app",
    ]);
  });

  test("an unsigned macOS package is signed ad hoc as the last step of the builder, then launched", () => {
    const unsigned = packageSteps(
      parsePackageArgs(["--prebuilt", "--mac", "--dir"]),
      MAC,
      { CSC_IDENTITY_AUTO_DISCOVERY: "false" },
      () => true,
    ).map((step) => step.argv.join(" "));
    expect(unsigned.slice(-2)).toEqual([
      "bunx electron-builder --config electron-builder.yml --dir --mac -c.mac.identity=- -c.mac.hardenedRuntime=false",
      "bun scripts/verify-mac-app.ts release/mac-arm64/SubKit.app",
    ]);
    const none = () => false;
    const developerId = () => true;
    expect(macSigningArgs([], {}, none)).toEqual([
      "-c.mac.identity=-",
      "-c.mac.hardenedRuntime=false",
    ]);
    expect(macSigningArgs([], {}, developerId)).toEqual([]);
    expect(macSigningArgs([], { CSC_LINK: "certificate" }, none)).toEqual([]);
    expect(macSigningArgs([], { CSC_NAME: "Developer ID" }, none)).toEqual([]);
    expect(macSigningArgs(["-c.mac.identity=Someone"], {}, none)).toEqual([]);
    expect(macAppPath(parsePackageArgs(["--dev"]))).toBe("release-dev/mac-arm64/SubKit Dev.app");
  });

  test("the launch smoke test fails on a crash, not on a clean start", () => {
    expect(launchProblem({ alive: true, code: null, signal: null })).toBeNull();
    expect(launchProblem({ alive: false, code: 0, signal: null })).toBeNull();
    expect(launchProblem({ alive: false, code: null, signal: "SIGKILL" })).toContain("SIGKILL");
    expect(launchProblem({ alive: false, code: 134, signal: null })).toContain("134");
  });

  test("the Windows package stages no local bundle, because Windows offers no local feature", () => {
    const run = (args: string[], host: { platform: string; arch: string }) =>
      packageSteps(parsePackageArgs(args), host).map((step) => step.argv.join(" "));
    const windows = [
      "bun scripts/build.ts --production",
      "bun scripts/notices.ts",
      "bunx electron-builder --config electron-builder.yml --win",
    ];
    expect(run(["--win"], WINDOWS)).toEqual(windows);
    expect(run(["--win"], MAC)).toEqual(windows);
    expect(run([], WINDOWS)).toEqual(windows.map((step) => step.replace(" --win", "")));
    expect(packagePlatform(parsePackageArgs(["--mac"]), WINDOWS).platform).toBe("darwin-arm64");
    expect(packagePlatform(parsePackageArgs([]), WINDOWS).platform).toBe("win32-x64");
  });

  test("the engine runs with the JIT entitlement and nothing more", () => {
    const entitlements = read(join(app, "assets/entitlements.mac.plist"));
    expect(entitlements.match(/<key>[^<]+<\/key>/g)).toEqual([
      "<key>com.apple.security.cs.allow-jit</key>",
    ]);
  });
});

describe("desktop release workflow", () => {
  const jobs = workflow.jobs;
  const steps = Object.values(jobs).flatMap((job) => job.steps);
  const scripts = steps.map((step) => step.run ?? "").join("\n");

  test("starts by hand, or after every release unless the owner opted out, never on a schedule", () => {
    expect(Object.keys(workflow.on).sort()).toEqual(["workflow_dispatch", "workflow_run"]);
    expect(jobs.resolve?.if).toContain("vars.DESKTOP_RELEASE_AUTO != 'false'");
    expect(jobs.resolve?.if).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(jobs.resolve?.if).toContain("github.event_name == 'workflow_dispatch'");
  });

  test("an automatic run starts only after a push to this repository", () => {
    expect(jobs.resolve?.if).toContain("github.event.workflow_run.event == 'push'");
    expect(jobs.resolve?.if).toContain(
      "github.event.workflow_run.head_repository.full_name == github.repository",
    );
  });

  test("resolves the release commit from the first-parent history of main", () => {
    const resolveSteps = jobs.resolve?.steps ?? [];
    const checkout = resolveSteps.find((step) => step.uses?.startsWith("actions/checkout@"));
    expect(checkout?.with?.ref).toBeUndefined();
    expect(checkout?.with?.["fetch-depth"]).toBe(0);
    const script =
      resolveSteps.find((step) => step.name === "Resolve the release commit")?.run ?? "";
    expect(script).toContain(
      'COMMIT=$(git rev-list --first-parent refs/remotes/origin/main | grep -Fx -- "$TAGGED")',
    );
    expect(script).toContain('[[ "$COMMIT" =~ ^[0-9a-f]{40}$ ]]');
    expect(script).toContain('[ "$COMMIT" = "$EXPECTED_COMMIT" ]');
    expect(script).toContain('echo "revision=$COMMIT"');
  });

  test("every build job checks out exactly the resolved commit", () => {
    const builds = Object.entries(jobs).filter(
      ([name]) => name !== "resolve" && name !== "promote",
    );
    expect(builds.length).toBe(5);
    expect(jobs.promote?.steps.some((step) => step.uses)).toBe(false);
    for (const [, job] of builds) {
      const checkouts = job.steps.filter((step) => step.uses?.startsWith("actions/checkout@"));
      expect(checkouts.length).toBe(1);
      expect(checkouts[0]?.with?.ref).toMatch(/^\$\{\{ needs\.resolve\.outputs\.revision \}\}$/);
      expect(checkouts[0]?.with?.["persist-credentials"]).toBe(false);
    }
    for (const step of steps)
      expect(String(step.with?.ref ?? "")).not.toMatch(/github\.event|inputs\.|head_/);
  });

  test("setup steps never read or write the Actions cache", () => {
    const setups = steps.filter((step) => step.uses?.startsWith("oven-sh/setup-bun@"));
    expect(setups.length).toBe(5);
    for (const step of setups) expect(step.with?.["no-cache"]).toBe(true);
    expect(steps.some((step) => step.uses?.startsWith("actions/cache"))).toBe(false);
  });

  test("uses only actions pinned to a commit", () => {
    const actions = steps.flatMap((step) => (step.uses ? [step.uses] : []));
    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) expect(action).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
  });

  test("ships the DMG once, without version, and keeps the versioned Windows installer", () => {
    const collect = jobs.publish?.steps.find(
      (step) => step.name === "Collect the artifacts of this run",
    );
    const script = collect?.run ?? "";
    expect(script).toContain('dmg="$assets/subkit-desktop-$VERSION-mac-arm64.dmg"');
    expect(script).toContain('[ ! -f "$dmg" ] || mv "$dmg" "$assets/subkit-desktop-mac-arm64.dmg"');
    expect(script).toContain('[ ! -f "$exe" ] || cp "$exe" "$assets/subkit-desktop-win-x64.exe"');
    expect(script).toContain('test ! -e "$dmg"');
    expect(script).toContain('compgen -G "$assets/*.dmg.blockmap"');
    expect(script).toContain('test -f "$assets/subkit-desktop-mac-arm64.dmg"');
    expect(script).not.toContain('cp "$dmg"');
    expect(script.indexOf("mv ")).toBeLessThan(script.indexOf("ASSETS_DIR="));
  });

  test("adds to the existing release and never creates or replaces one", () => {
    expect(scripts).toContain('gh release upload "$TAG"');
    expect(scripts).not.toContain("gh release create");
    expect(scripts).not.toContain("--clobber");
    expect(scripts).not.toContain("electron-builder");
    expect(scripts).not.toMatch(/bun run package(?![^\n]*--publish never)[^\n]*--(mac|win|linux)/);
    expect(scripts.match(/--publish never/g)?.length).toBe(6);
  });

  test("builds two platforms, each from its own engine job, and no Linux", () => {
    expect(Object.keys(jobs)).toEqual([
      "resolve",
      "engine-darwin",
      "engine-windows",
      "macos",
      "windows",
      "publish",
      "promote",
    ]);
    expect(jobs["engine-darwin"]?.needs).toBe("resolve");
    expect(jobs["engine-windows"]?.needs).toBe("resolve");
    expect(jobs.macos?.needs).toEqual(["resolve", "engine-darwin"]);
    expect(jobs.windows?.needs).toEqual(["resolve", "engine-windows"]);
    expect(jobs.publish?.needs).toEqual(["resolve", "macos", "windows"]);
    expect(workflowText).not.toMatch(/linux|AppImage|latest-linux/i);
  });

  test("each platform is independent: no job of one platform waits for the other", () => {
    const needs = (name: string) => [jobs[name]?.needs ?? []].flat();
    for (const name of ["engine-darwin", "macos"])
      expect(needs(name).filter((need) => need.includes("windows"))).toEqual([]);
    for (const name of ["engine-windows", "windows"])
      expect(needs(name).filter((need) => need.includes("darwin") || need === "macos")).toEqual([]);
    for (const name of Object.keys(jobs)) expect(jobs[name]?.["continue-on-error"]).toBeUndefined();
    expect(jobs["engine-darwin"]?.if).toContain("needs.resolve.outputs.macos == 'true'");
    expect(jobs["engine-windows"]?.if).toContain("needs.resolve.outputs.windows == 'true'");
  });

  test("publishes what built, never in a dry run", () => {
    const condition = jobs.publish?.if ?? "";
    expect(condition).toContain("!cancelled()");
    expect(condition).toContain("needs.resolve.outputs.dry_run != 'true'");
    expect(condition).toContain(
      "(needs.macos.result == 'success' || needs.windows.result == 'success')",
    );
    const collect = (jobs.publish?.steps ?? []).find(
      (step) => step.name === "Collect the artifacts of this run",
    );
    const script = collect?.run ?? "";
    expect(script).toMatch(
      /if \[ "\$MACOS_RESULT" = "success" \]; then\s+names="\$names desktop-macos"\s+feeds="\$feeds latest-mac\.yml"\s+else\s+echo "::warning::/,
    );
    expect(script).toMatch(
      /if \[ "\$WINDOWS_RESULT" = "success" \]; then\s+names="\$names desktop-windows"\s+feeds="\$feeds latest\.yml"\s+else\s+echo "::warning::/,
    );
    expect(script).toContain('echo "FEEDS=$feeds" >> "$GITHUB_ENV"');
    const verifies = (jobs.publish?.steps ?? [])
      .map((step) => step.run ?? "")
      .filter((run) => run.includes("verify-feed.ts"));
    expect(verifies).toHaveLength(2);
    for (const run of verifies) expect(run).toMatch(/verify-feed\.ts "\$\w+" "\$VERSION" \$FEEDS/);
  });

  test("marks the release latest only after the desktop assets", () => {
    const promote = jobs.promote;
    expect(promote?.needs).toEqual(["resolve", "publish"]);
    const condition = promote?.if ?? "";
    expect(condition).toContain("!cancelled()");
    expect(condition).toContain("needs.resolve.outputs.dry_run != 'true'");
    expect(condition).not.toContain("needs.publish.result");
    expect(condition).not.toContain("DESKTOP_RELEASE_AUTO");
    expect(condition).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(condition).toContain("!inputs.unsigned_dry_run");
    const script = promote?.steps.map((step) => step.run ?? "").join("\n") ?? "";
    expect(script).toContain('gh release edit "$TAG" --repo "$GITHUB_REPOSITORY" --latest');
    expect(script).toContain("isDraft or .isPrerelease");
    expect(script).toContain("sort -V | tail -n 1");
    expect(script).toContain("for asset in latest-mac.yml subkit-desktop-mac-arm64.dmg; do");
    expect(script).toMatch(
      /::error::\$TAG stays unpromoted, it lacks SubKit Desktop assets:\$missing[^\n]*\n\s+exit 1/,
    );
    expect(script).toContain("releases/latest\" --jq '.tag_name'");
    expect(script.indexOf("::error::$TAG stays unpromoted")).toBeLessThan(
      script.indexOf("--latest"),
    );
    const publishScripts = (jobs.publish?.steps ?? []).map((step) => step.run ?? "").join("\n");
    expect(publishScripts).not.toContain("--latest");
  });

  test("missing signing values of one platform skip and flag only that platform", () => {
    const resolveSteps = jobs.resolve?.steps ?? [];
    const step = resolveSteps.find(
      (candidate) => candidate.name === "Choose the platforms whose signing values are set",
    );
    const script = step?.run ?? "";
    expect(step?.if).toContain("dry_run != 'true'");
    expect(script).toContain(
      "macos=$(missing_of CSC_LINK CSC_KEY_PASSWORD APPLE_API_KEY APPLE_API_KEY_ID APPLE_API_ISSUER)",
    );
    expect(script).toContain("windows=$(missing_of WIN_CSC_LINK WIN_CSC_KEY_PASSWORD)");
    expect(script).toMatch(/::warning::the macOS signing values[\s\S]*macos=false/);
    expect(script).toMatch(/::warning::the Windows signing values[\s\S]*windows=false/);
    expect(script).toContain("release=$(missing_of RELEASE_SIGNING_KEY)");
    const outputs = (jobs.resolve as { outputs?: Record<string, string> }).outputs ?? {};
    expect(outputs.macos).toContain("steps.platforms.outputs.macos || 'true'");
    expect(outputs.windows).toContain("steps.platforms.outputs.windows || 'true'");
  });

  test("builds each engine for its own target and starts the Windows engine on Windows", () => {
    const build = (name: string) =>
      (jobs[name]?.steps ?? [])
        .map((step) => step.run ?? "")
        .filter((run) => run.includes("bun run build desktop-engine"));
    expect(build("engine-darwin")).toEqual([
      expect.stringContaining("bun run build desktop-engine --target darwin-arm64"),
    ]);
    expect(build("engine-windows")).toEqual([
      expect.stringContaining("bun run build desktop-engine --target windows-x64"),
    ]);
    const start = (jobs.windows?.steps ?? []).find(
      (step) => step.name === "Start the Windows engine on Windows",
    );
    expect(start?.run).toContain("--name engine-desktop-win");
    expect(start?.run).toContain('"$engine" --smoke');
  });

  test("always builds the local-mode engine and packages macOS with the one builder config", () => {
    expect(workflowText).not.toMatch(/local_engine|LOCAL_ENGINE|BUILDER_CONFIG|local-engine\.yml/);
    const staging = steps.filter((step) => step.run?.includes("--name engine-desktop-mac"));
    expect(staging.length).toBe(1);
    expect(staging[0]?.if).toBeUndefined();
  });

  test("signs the macOS engine with the app entitlements, notarizes it and starts it", () => {
    const engine = jobs["engine-darwin"]?.steps.map((step) => step.run ?? "").join("\n") ?? "";
    expect(engine).toContain("bun run build desktop-engine --target darwin-arm64");
    expect(engine).toContain(
      'sh scripts/codesign-macos.sh dist/engine-desktop/mac/arm64/engine "$identity" apps/desktop/assets/entitlements.mac.plist',
    );
    expect(engine).toContain("sh scripts/notarize-macos.sh dist/engine-desktop/mac/arm64/engine");
    expect(engine).toContain('"$engine" --smoke');
    expect(engine).not.toContain("x64");
    expect(scripts).toContain("com.apple.security.cs.allow-jit");
  });

  test("fetches, signs and checks PostgreSQL for Apple silicon only, never on Windows", () => {
    const mac = jobs.macos?.steps ?? [];
    const fetch = mac.find((step) => step.name === "Fetch PostgreSQL for local mode");
    const sign = mac.find(
      (step) => step.name === "Sign PostgreSQL, agent-desktop and agent-browser",
    );
    const check = mac.find((step) => step.name?.startsWith("Check that the app carries"));
    expect(fetch?.if).toBeUndefined();
    expect(fetch?.run).toContain("scripts/fetch-postgres.ts --target darwin-arm64");
    expect(sign?.if).toContain("dry_run != 'true'");
    expect(sign?.run).toContain('sh scripts/codesign-macos-folder.sh "$postgres" "$identity"');
    expect(sign?.run).not.toContain("entitlements");
    expect(check?.run).toContain("local/postgres/bin/postgres");
    expect(check?.run).toContain("local/engine");
    const windows = (jobs.windows?.steps ?? []).map((step) => step.run ?? "").join("\n");
    expect(windows).not.toContain("postgres");
    expect(mac.map((step) => step.run ?? "").join("\n")).not.toMatch(/\bx64\b|x86_64/);
  });

  test("fetches and presigns agent-desktop and agent-browser before the mac build", () => {
    const mac = jobs.macos?.steps ?? [];
    const names = mac.map((step) => step.name ?? "");
    const fetch = mac.find((step) => step.name === "Fetch agent-desktop and agent-browser");
    const sign = mac.find(
      (step) => step.name === "Sign PostgreSQL, agent-desktop and agent-browser",
    );
    const check = mac.find((step) => step.name?.startsWith("Check that the app carries"));
    expect(fetch?.if).toBeUndefined();
    expect(fetch?.run).toContain("bun run scripts/fetch-agent-desktop.ts");
    expect(fetch?.run).toContain("bun run scripts/fetch-agent-browser.ts darwin-arm64");
    expect(sign?.run).toContain('scripts/fetch-agent-desktop.ts --sign "$identity"');
    expect(sign?.run).toContain(
      'sh scripts/codesign-macos-folder.sh apps/desktop/resources/agent-browser/darwin-arm64 "$identity"',
    );
    const build = names.indexOf("Build, sign and notarize");
    const dry = names.indexOf("Build unsigned dry run");
    for (const name of [fetch?.name, sign?.name]) {
      expect(names.indexOf(name ?? "")).toBeGreaterThan(-1);
      expect(names.indexOf(name ?? "")).toBeLessThan(build);
      expect(names.indexOf(name ?? "")).toBeLessThan(dry);
    }
    expect(check?.run).toContain("agent-browser/agent-browser");
    expect(check?.run).toContain("Helpers/agent-desktop/agent-desktop");
  });

  test("hands signing secrets only to steps that do not run in a dry run", () => {
    for (const job of Object.values(jobs))
      for (const step of job.steps) {
        const secrets = Object.values(step.env ?? {}).filter(
          (value) => value.includes("secrets.") && !value.includes("secrets.GITHUB_TOKEN"),
        );
        if (secrets.length)
          expect(`${job.if ?? ""} ${step.if ?? ""}`).toContain("dry_run != 'true'");
      }
  });

  test("windows can ship without code signing, then skips the Authenticode check", () => {
    const windows = jobs.windows?.steps ?? [];
    const unsigned = windows.find((step) => step.name === "Build without code signing");
    expect(unsigned?.if).toContain("windows_signing == 'none'");
    expect(unsigned?.env?.SUBKIT_DESKTOP_UPDATES).toBe("1");
    expect(unsigned?.run).toContain("-c.win.verifyUpdateCodeSignature=false");
    const verify = windows.find((step) => step.name === "Verify Authenticode signatures");
    expect(verify?.if).toContain("windows_signing != 'none'");
  });

  test("a dry run builds without updates, a release build requires them", () => {
    const builds = steps.filter((step) => step.run?.includes("bun run package --prebuilt"));
    expect(builds.length).toBe(6);
    for (const step of builds) {
      const dry = step.if?.includes("dry_run == 'true'") ?? false;
      expect(step.env?.SUBKIT_DESKTOP_UPDATES).toBe(dry ? "0" : "1");
    }
  });

  test("the macOS app is verified and launched after packaging, signed or not", () => {
    const launch = jobs.macos?.steps.find(
      (step) => step.name === "Verify the signature and launch the app",
    );
    expect(launch?.if).toBeUndefined();
    expect(launch?.run).toContain("codesign --verify --deep --strict --verbose=2");
    expect(launch?.run).toContain('"$app/Contents/MacOS/SubKit" "--user-data-dir=$profile"');
    const names = jobs.macos?.steps.map((step) => step.name ?? "") ?? [];
    expect(names.indexOf("Verify the signature and launch the app")).toBeGreaterThan(
      names.indexOf("Build unsigned dry run"),
    );
    const dry = steps.find(
      (step) => step.name === "Build unsigned dry run" && step.run?.includes("--mac"),
    );
    expect(dry?.run).toContain("-c.mac.identity=- -c.mac.hardenedRuntime=false");
  });

  test("a busy DMG mount is retried before it is detached by force", () => {
    const verify = jobs.macos?.steps.find(
      (step) => step.name === "Verify signature, Gatekeeper and notarization ticket",
    );
    expect(verify?.run).toContain('if hdiutil detach "$mount"; then detached=true; break; fi');
    expect(verify?.run).toContain('[ "$detached" = true ] || hdiutil detach -force "$mount"');
  });

  test("every package build keeps the workspace dependencies out of the app", () => {
    const builds = steps.filter((step) => step.run?.includes("bun run package --prebuilt"));
    for (const step of builds)
      expect(step.run).toContain(
        '-c.npmRebuild=true "-c.beforeBuild=$RUNNER_TEMP/before-build.cjs"',
      );
    const hooks = steps.filter((step) => step.run?.includes('> "$RUNNER_TEMP/before-build.cjs"'));
    expect(hooks.length).toBe(2);
    for (const step of hooks)
      expect(step.run).toContain(
        readFileSync(join(app, "scripts/before-build.cjs"), "utf8").trim(),
      );
  });

  test("verifies signatures, notarization and the feed before anything is uploaded", () => {
    for (const check of [
      "codesign --verify --deep --strict",
      "spctl -a -t exec",
      "xcrun stapler validate",
      "verify /pa /all /v",
      "scripts/verify-feed.ts",
      "sha256sum --strict --check SHA256SUMS-desktop",
    ])
      expect(scripts).toContain(check);
    const publish = jobs.publish?.steps.map((step) => step.name ?? step.uses ?? "") ?? [];
    expect(publish.indexOf("Verify the update feeds against the artifacts")).toBeLessThan(
      publish.indexOf("Add the artifacts to the existing release"),
    );
    expect(publish.indexOf("Verify signature against the updater trust root")).toBeLessThan(
      publish.indexOf("Add the artifacts to the existing release"),
    );
  });
});
