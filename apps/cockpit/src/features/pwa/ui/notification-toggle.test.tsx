import { expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import { InstallationProvider, useInstallation } from "@/app/installation-provider";
import { clearFailure, failureSnapshot } from "@/lib/action-failure";
import { translate } from "@/lib/i18n";
import { I18nContext, type I18nValue } from "@/lib/i18n-context";
import { DeviceNotificationSwitch, useDeviceNotifications } from "./installation-dialogs";

test("bug #1044: desktop hides Web Push and browser failures stay local with recovery", async () => {
  if (!process.env.SUBKIT_PUSH_TEST_CHILD) {
    const child = Bun.spawnSync([process.execPath, "test", import.meta.path], {
      env: { ...process.env, SUBKIT_PUSH_TEST_CHILD: "1" },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(child.exitCode, new TextDecoder().decode(child.stderr)).toBe(0);
    return;
  }
  const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost/cockpit/" });
  for (const [key, value] of Object.entries({
    window: dom.window,
    HTMLFormElement: dom.window.HTMLFormElement,
    HTMLElement: dom.window.HTMLElement,
    HTMLInputElement: dom.window.HTMLInputElement,
    document: dom.window.document,
    navigator: dom.window.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  let stage = "desktop";
  let saves = 0;
  let subscriptions = 0;
  let releases = 0;
  const subscription = {
    options: {},
    toJSON: () => ({
      endpoint: "https://push.example.test/device",
      keys: { auth: "auth", p256dh: "key" },
    }),
    unsubscribe: async () => {
      releases++;
      return true;
    },
  };
  let controller: { scriptURL: string; postMessage(value: unknown): void } | null = null;
  Object.defineProperty(navigator, "serviceWorker", {
    value: {
      get controller() {
        return controller;
      },
      addEventListener() {},
      removeEventListener() {},
      getRegistration: async () => undefined,
      register: async () => {
        if (stage === "worker") throw new Error("offline");
        return {
          active: { state: "activated" },
          pushManager: {
            getSubscription: async () => null,
            subscribe: async () => {
              subscriptions++;
              if (stage === "service")
                throw new DOMException("Push service unavailable", "AbortError");
              return subscription;
            },
          },
        };
      },
    },
  });
  const notification = {
    permission: "default",
    requestPermission: async () => (stage === "permission" ? "denied" : "granted"),
  };
  Object.defineProperty(globalThis, "Notification", { value: notification });
  Object.assign(window, {
    isSecureContext: true,
    PushManager: {},
    Notification: notification,
    subkitDesktop: {},
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_url, init) => {
    if (init?.method === "PUT") {
      if (stage === "save") throw new Error("offline");
      saves++;
    }
    return new Response(
      JSON.stringify(
        init?.method === "POST"
          ? {
              public_key: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString(
                "base64url",
              ),
            }
          : { subscribed: false, handled_by_app: false },
      ),
      { headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;
  let controls: ReturnType<typeof useDeviceNotifications>;
  let installation: ReturnType<typeof useInstallation>;
  function Probe() {
    installation = useInstallation();
    controls = useDeviceNotifications(true);
    return (
      <DeviceNotificationSwitch
        state={controls.state}
        onToggle={controls.toggle}
        label="Notifications"
        hint="Neutral notifications"
      />
    );
  }
  const i18n = { t: (key: Parameters<typeof translate>[1]) => translate("en", key) } as I18nValue;
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.getElementById("root")!);
  const render = async (key: string) => {
    await act(async () => {
      root.render(
        <I18nContext.Provider value={i18n}>
          <InstallationProvider key={key} identity={{ tenantId: "tenant", userId: "user" }}>
            <Probe />
          </InstallationProvider>
        </I18nContext.Provider>,
      );
    });
  };
  try {
    clearFailure();
    await render("desktop");
    expect(document.querySelector('[role="switch"]')).toBeNull();
    expect(document.body.textContent).toContain("The installed app already notifies");
    expect(subscriptions).toBe(0);
    delete (window as unknown as { subkitDesktop?: unknown }).subkitDesktop;
    const installedPath = "/cockpit/i/11111111-1111-4111-8111-111111111111/";
    stage = "worker";
    for (const [query, expected] of [
      ["", null],
      ["?incoming=invalid", null],
      ["?incoming=sign-in", "sign-in"],
      ["?incoming=retry", "retry"],
      ["?incoming=22222222-2222-4222-8222-222222222222", "unavailable"],
    ] as const) {
      window.history.replaceState(null, "", installedPath + query);
      await render(`startup-${query}`);
      expect(installation!.incomingError).toBe(expected);
      expect(installation!.incoming).toBeNull();
      await act(async () => controls.toggle(true));
      expect(document.querySelector('[role="alert"]')?.textContent).toContain(
        "worker is unavailable",
      );
      expect(failureSnapshot().failure).toBeNull();
      expect(saves).toBe(0);
    }
    const requests: unknown[] = [];
    controller = {
      scriptURL: `${window.location.origin}${installedPath}sw.js`,
      postMessage: (value) => requests.push(value),
    };
    await render("existing-controller");
    expect(requests).toContainEqual({
      type: "take-incoming",
      id: "22222222-2222-4222-8222-222222222222",
    });
    expect(installation!.incomingError).toBeNull();
    await act(async () => {
      installation.stageIncoming({ title: "Notes", text: "Retained draft", url: "", files: [] });
    });
    expect(installation!.incoming?.text).toBe("Retained draft");
    controller = null;
    for (const pathname of ["/cockpit/", "/cockpit/i/11111111-1111-4111-8111-111111111111/"]) {
      window.history.replaceState(null, "", pathname);
      stage = "initial";
      notification.permission = "default";
      saves = 0;
      releases = 0;
      await render(pathname);
      for (const [failure, message] of [
        ["permission", "permission was not granted"],
        ["worker", "worker is unavailable"],
        ["service", "push service is unavailable"],
        ["save", "could not be saved"],
      ]) {
        stage = failure!;
        await act(async () => {
          await controls.toggle(true);
        });
        expect(document.querySelector('[role="alert"]')?.textContent).toContain(message!);
        expect(failureSnapshot().failure).toBeNull();
        expect(controls!.state.checked).toBe(false);
      }
      expect(releases).toBe(1);
      stage = "success";
      notification.permission = "granted";
      await act(async () => {
        await controls.toggle(true);
      });
      expect(saves).toBe(1);
      expect(document.querySelector('[role="alert"]')).toBeNull();
      expect(controls!.state.checked).toBe(true);
    }
  } finally {
    await act(async () => root.unmount());
    globalThis.fetch = originalFetch;
    dom.window.close();
  }
}, 30_000);
