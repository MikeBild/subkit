import { describe, expect, test } from "bun:test";
import {
  enableBrowserPush,
  rebindPushSubscription,
  releaseBrowserPush,
  restoreBrowserPush,
} from "./installation-browser";
import { incomingFromLaunchFiles, incomingReceiptForIdentity } from "./installation-provider";

const identity = { tenantId: "tenant-a", userId: "user-a" };
const currentKey = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString("base64url");
const previousKey = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 2)]).toString("base64url");

function pushSubscription(key: string, log: string[]) {
  const bytes = Uint8Array.from(Buffer.from(key, "base64url"));
  return {
    key,
    options: { applicationServerKey: bytes.buffer, userVisibleOnly: true },
    unsubscribe: async () => {
      log.push(`unsubscribe:${key}`);
      return true;
    },
  } as unknown as PushSubscription & { key: string };
}

function rebindFixture(input: {
  permission: NotificationPermission;
  existing: string | null;
  subscribed: boolean;
}) {
  const log: string[] = [];
  const saved: string[] = [];
  const registration = {
    pushManager: {
      getSubscription: async () => (input.existing ? pushSubscription(input.existing, log) : null),
      subscribe: async (options: PushSubscriptionOptionsInit) => {
        const key = Buffer.from(options.applicationServerKey as Uint8Array).toString("base64url");
        log.push(`subscribe:${key}`);
        return pushSubscription(key, log);
      },
    },
  } as unknown as ServiceWorkerRegistration;
  return {
    log,
    saved,
    run: () =>
      rebindPushSubscription({
        registration,
        permission: input.permission,
        status: async () => ({ subscribed: input.subscribed }),
        prepare: async () => ({ public_key: currentKey }),
        save: async (subscription) => {
          saved.push((subscription as PushSubscription & { key: string }).key);
        },
      }),
  };
}

describe("installed app push re-bind", () => {
  test("re-binds an existing device subscription to a renewed session without asking again", async () => {
    const fixture = rebindFixture({
      permission: "granted",
      existing: currentKey,
      subscribed: false,
    });
    expect(await fixture.run()).toBeTrue();
    expect(fixture.saved).toEqual([currentKey]);
    expect(fixture.log).toEqual([]);
  });

  test("leaves a bound subscription untouched", async () => {
    const fixture = rebindFixture({
      permission: "granted",
      existing: currentKey,
      subscribed: true,
    });
    expect(await fixture.run()).toBeTrue();
    expect(fixture.saved).toEqual([]);
  });

  test("replaces a subscription made with another server key", async () => {
    const fixture = rebindFixture({
      permission: "granted",
      existing: previousKey,
      subscribed: true,
    });
    expect(await fixture.run()).toBeTrue();
    expect(fixture.log).toEqual([`unsubscribe:${previousKey}`, `subscribe:${currentKey}`]);
    expect(fixture.saved).toEqual([currentKey]);
  });

  test("never subscribes without granted permission or an existing subscription", async () => {
    const prompt = rebindFixture({
      permission: "default",
      existing: currentKey,
      subscribed: false,
    });
    expect(await prompt.run()).toBeFalse();
    expect(prompt.saved).toEqual([]);
    const none = rebindFixture({ permission: "granted", existing: null, subscribed: false });
    expect(await none.run()).toBeFalse();
    expect(none.saved).toEqual([]);
    expect(none.log).toEqual([]);
  });
});

describe("installation provider receipt boundary", () => {
  test("accepts one bounded receipt only for the authenticated installation identity", () => {
    const receipt = {
      title: "",
      text: "untrusted share",
      url: "",
      files: [],
      tenantId: "tenant-a",
      userId: "user-a",
    };
    expect(incomingReceiptForIdentity(receipt, identity)).toEqual(receipt);
  });

  test("drops stale or malformed worker receipts before they reach a UI", () => {
    const receipt = {
      title: "",
      text: "untrusted share",
      url: "",
      files: [],
      tenantId: "tenant-b",
      userId: "user-a",
    };
    expect(incomingReceiptForIdentity(receipt, identity)).toBeNull();
    expect(
      incomingReceiptForIdentity(
        { ...identity, title: "", text: "", url: "javascript:alert(1)", files: [] },
        identity,
      ),
    ).toBeNull();
  });

  test("reads only a bounded native file launch after the platform hands over file handles", async () => {
    const value = await incomingFromLaunchFiles([
      { getFile: async () => new File(["notes"], "notes.md", { type: "text/markdown" }) },
    ]);
    expect(value.files[0]?.name).toBe("notes.md");
    const handles = Array.from({ length: 11 }, () => ({
      getFile: async () => new File(["x"], "x.txt"),
    }));
    await expect(incomingFromLaunchFiles(handles)).rejects.toThrow("incoming_too_many_files");
  });
});

describe("browser tab push lifecycle", () => {
  const origin = "https://app.example.test";
  const installed = "/cockpit/i/11111111-1111-4111-8111-111111111111/";

  function browserWorkers(input: { existing?: string | null; scope?: string } = {}) {
    const log: string[] = [];
    const registration = {
      scope: input.scope ?? `${origin}/cockpit/`,
      active: { state: "activated" },
      pushManager: {
        getSubscription: async () =>
          input.existing ? pushSubscription(input.existing, log) : null,
        subscribe: async (options: PushSubscriptionOptionsInit) => {
          const key = Buffer.from(options.applicationServerKey as Uint8Array).toString("base64url");
          log.push(`subscribe:${key}`);
          return pushSubscription(key, log);
        },
      },
    } as unknown as ServiceWorkerRegistration;
    const container = {
      register: async (url: string, options?: RegistrationOptions) => {
        log.push(`register:${url}:${options?.scope}:${options?.updateViaCache}`);
        return registration;
      },
      getRegistration: async (url?: string) => {
        log.push(`getRegistration:${url}`);
        return registration;
      },
    };
    return { log, container };
  }

  test("mounting the Cockpit tab only re-binds and never registers a worker", async () => {
    const workers = browserWorkers({ existing: currentKey });
    const bound = await restoreBrowserPush({
      container: workers.container,
      origin,
      pathname: "/cockpit/flows",
      permission: "granted",
      status: async () => ({ subscribed: true }),
      prepare: async () => ({ public_key: currentKey }),
      rebind: async () => true,
    });
    expect(bound).toBeTrue();
    expect(workers.log).toEqual(["getRegistration:/cockpit/"]);
  });

  test("the installed app never touches the browser tab worker", async () => {
    const workers = browserWorkers({ existing: currentKey });
    expect(
      await restoreBrowserPush({
        container: workers.container,
        origin,
        pathname: installed,
        permission: "granted",
        status: async () => ({ subscribed: true }),
        prepare: async () => ({ public_key: currentKey }),
        rebind: async () => true,
      }),
    ).toBeFalse();
    expect(
      await enableBrowserPush({
        container: workers.container,
        pathname: installed,
        requestPermission: async () => "granted",
        prepare: async () => ({ public_key: currentKey }),
        save: async () => {},
        device: () => null,
      }),
    ).toBeFalse();
    expect(workers.log).toEqual([]);
  });

  test("an explicit enable registers the /cockpit/ worker and stores the device", async () => {
    const workers = browserWorkers();
    const saved: Array<{ key: string; device: string | null }> = [];
    const prompts: string[] = [];
    expect(
      await enableBrowserPush({
        container: workers.container,
        pathname: "/cockpit/",
        requestPermission: async () => {
          prompts.push("permission");
          return "granted";
        },
        prepare: async () => ({ public_key: currentKey }),
        save: async (subscription, device) => {
          saved.push({ key: (subscription as PushSubscription & { key: string }).key, device });
        },
        device: () => "66666666-6666-4666-8666-666666666666",
      }),
    ).toBeTrue();
    expect(prompts).toEqual(["permission"]);
    expect(workers.log).toEqual([
      "register:/cockpit/sw.js:/cockpit/:none",
      `subscribe:${currentKey}`,
    ]);
    expect(saved).toEqual([{ key: currentKey, device: "66666666-6666-4666-8666-666666666666" }]);
  });

  test("a denied permission registers nothing", async () => {
    const workers = browserWorkers();
    expect(
      await enableBrowserPush({
        container: workers.container,
        pathname: "/cockpit/",
        requestPermission: async () => "denied",
        prepare: async () => ({ public_key: currentKey }),
        save: async () => {},
        device: () => null,
      }),
    ).toBeFalse();
    expect(workers.log).toEqual([]);
  });

  test("a failed save releases the new subscription", async () => {
    const workers = browserWorkers({ existing: previousKey });
    await expect(
      enableBrowserPush({
        container: workers.container,
        pathname: "/cockpit/",
        requestPermission: async () => "granted",
        prepare: async () => ({ public_key: currentKey }),
        save: async () => {
          throw new Error("offline");
        },
        device: () => null,
      }),
    ).rejects.toThrow("offline");
    expect(workers.log).toEqual([
      "register:/cockpit/sw.js:/cockpit/:none",
      `unsubscribe:${previousKey}`,
      `subscribe:${currentKey}`,
      `unsubscribe:${currentKey}`,
    ]);
  });

  test("enabling the installed app releases the browser tab subscription", async () => {
    const workers = browserWorkers({ existing: currentKey });
    expect(await releaseBrowserPush(workers.container, origin, currentKey)).toBeTrue();
    expect(workers.log).toEqual(["getRegistration:/cockpit/", `unsubscribe:${currentKey}`]);
    const other = browserWorkers({ existing: currentKey, scope: `${origin}${installed}` });
    expect(await releaseBrowserPush(other.container, origin, currentKey)).toBeFalse();
    expect(other.log).toEqual(["getRegistration:/cockpit/"]);
  });

  test("enabling the installed app keeps another workspace's browser tab subscription", async () => {
    const workers = browserWorkers({ existing: previousKey });
    expect(await releaseBrowserPush(workers.container, origin, currentKey)).toBeFalse();
    expect(workers.log).toEqual(["getRegistration:/cockpit/"]);
  });
});

test("bug #1044: worker registration failure names the worker stage", async () => {
  await expect(
    enableBrowserPush({
      container: {
        register: async () => {
          throw new Error("offline");
        },
      },
      pathname: "/cockpit/",
      requestPermission: async () => "granted",
      prepare: async () => ({ public_key: currentKey }),
      save: async () => {},
      device: () => null,
    }),
  ).rejects.toThrow("push_worker_unavailable");
});
