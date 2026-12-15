import { describe, expect, test } from "bun:test";
import {
  type AuthorityEnvironments,
  channelState,
  configuredEnvironmentOf,
  runEnvironmentOf,
} from "./workflow-detail";

const VERSION = "8b9807dd-d352-4583-8293-55f7fae9dc89";

function environments(prodReady: boolean): AuthorityEnvironments {
  return {
    prod: prodReady
      ? ({
          ready_for_new_run: true,
          workflow_version_id: VERSION,
          version: 3,
          state: "approved",
          valid_until: null,
          max_runs: null,
        } as unknown as AuthorityEnvironments["prod"])
      : null,
    dev: null,
  } as AuthorityEnvironments;
}

describe("“Run” promises a live run only when an approval covers it", () => {
  test("an approval of the current version runs live there", () => {
    expect(runEnvironmentOf(environments(true), VERSION)).toBe("prod");
  });

  test("a schedule alone is no approval: no live run, but the page still names its environment", () => {
    expect(runEnvironmentOf(environments(false), VERSION)).toBeNull();
    expect(configuredEnvironmentOf(environments(false), VERSION, "prod")).toBe("prod");
  });

  test("an approval of an older version does not cover the current one", () => {
    expect(runEnvironmentOf(environments(true), "another-version")).toBeNull();
  });
});

describe("start channels read “on” only when a start through them would run", () => {
  test("enabled and approved is on, enabled without approval waits, disabled is off", () => {
    expect(channelState(true, true)).toBe("on");
    expect(channelState(true, false)).toBe("waiting");
    expect(channelState(false, true)).toBe("off");
    expect(channelState(false, false)).toBe("off");
  });
});
