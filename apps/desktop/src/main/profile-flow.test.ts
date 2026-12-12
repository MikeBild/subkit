import { beforeEach, describe, expect, mock, test } from "bun:test";

const ORIGIN = "https://subkit.example.com";
const LINK = `${ORIGIN}/cockpit/invite#wf_invite_abcdefgh12345678`;
const DESCRIPTOR = {
  version: "14.10.0",
  clients: { desktop: { login: { callbacks: ["subkit://callback"] } } },
};

const versionAnswer = { broken: false };

mock.module("electron", () => ({
  app: {
    isPackaged: false,
    getVersion: () => {
      if (versionAnswer.broken) throw new Error("no version");
      return "14.10.0";
    },
  },
  net: { fetch: async () => Response.json(DESCRIPTOR) },
  clipboard: {},
  dialog: {},
  shell: {},
}));
mock.module("./channel.ts", () => ({ CHANNEL: { scheme: "subkit", channel: "production" } }));
mock.module("./app-log.ts", () => ({ appLog: { info: () => {}, warn: () => {} } }));
mock.module("./diagnostics.ts", () => ({ diagnosticsText: () => "" }));
mock.module("./onboarding-flow.ts", () => ({
  enterWorkspace: async () => {},
  loadOnboarding: async () => {},
}));

const { ProfileFlow } = await import("./profile-flow.ts");
type Core = ConstructorParameters<typeof ProfileFlow>[0];

function flowWith(start: () => Promise<void>) {
  const recorded: [string, unknown][] = [];
  const started: unknown[][] = [];
  const core = {
    login: {
      start: (...args: unknown[]) => {
        started.push(args);
        return start();
      },
    },
    record: (scope: string, error: unknown) => recorded.push([scope, error]),
  } as unknown as Core;
  return { flow: new ProfileFlow(core), recorded, started };
}

describe("profile flow: a join that cannot start is logged and rethrown", () => {
  beforeEach(() => {
    versionAnswer.broken = false;
  });

  test("a login start that throws records login.join-invite with the error", async () => {
    const failure = new Error("browser");
    const { flow, recorded, started } = flowWith(() => Promise.reject(failure));
    await expect(flow.joinInvite(LINK)).rejects.toBe(failure);
    expect(started).toHaveLength(1);
    expect(started[0]?.[0]).toBe(ORIGIN);
    expect(recorded).toEqual([["login.join-invite", failure]]);
  });

  test("a server check that throws records login.join-invite before login starts", async () => {
    versionAnswer.broken = true;
    const { flow, recorded, started } = flowWith(() => Promise.resolve());
    await expect(flow.joinInvite(LINK)).rejects.toThrow("no version");
    expect(started).toEqual([]);
    expect(recorded.map(([scope]) => scope)).toEqual(["login.join-invite"]);
  });

  test("a join that starts records nothing, an unreadable link is no join", async () => {
    const { flow, recorded } = flowWith(() => Promise.resolve());
    expect((await flow.joinInvite(LINK))?.status).toBe("compatible");
    expect(await flow.joinInvite("not a link")).toBeNull();
    expect(recorded).toEqual([]);
  });

  test("a sign-in start that throws records login.sign-in", async () => {
    const failure = new Error("browser");
    const { flow, recorded } = flowWith(() => Promise.reject(failure));
    await expect(flow.signIn(ORIGIN)).rejects.toBe(failure);
    expect(recorded).toEqual([["login.sign-in", failure]]);
  });
});

test("a notification link waits for its own profile and opens only once", () => {
  const views: string[] = [];
  const flow = new ProfileFlow({
    store: { data: { activeProfileId: "active", profiles: [{ id: "target" }] } },
    showConnect: (view: string) => views.push(view),
  } as unknown as Core);
  flow.openNotification("target", "/executions/run");
  expect(views).toEqual(["connect"]);
  expect(flow.notificationHref("active")).toBeUndefined();
  expect(flow.notificationHref("target")).toBe("/executions/run");
  expect(flow.notificationHref("target")).toBeUndefined();
});
