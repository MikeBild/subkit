import { beforeEach, expect, mock, test } from "bun:test";

mock.module("electron", () => ({ app: { getVersion: () => "14.18.4", isPackaged: false } }));
const shown: string[] = [];
mock.module("./notify.ts", () => ({
  showNotification: (content: { id: string }) => shown.push(content.id),
}));
mock.module("./login-item.ts", () => ({
  launchesAtLogin: () => false,
  setLaunchAtLogin: () => {},
}));

const { SettingsFlow } = await import("./settings-flow.ts");
const { emptyStore, notificationsOn } = await import("../shared/profiles.ts");

beforeEach(() => {
  shown.length = 0;
});

function fresh() {
  let data = emptyStore();
  const flow = new SettingsFlow({
    data: () => data,
    update: (change) => {
      data = change(data);
    },
    changeHours: () => false,
    locale: () => "en",
    updateState: () => ({ phase: "idle" }),
    completed: () => {},
    open: () => {},
    render: () => {},
    onError: () => {},
  });
  return { flow, on: () => notificationsOn(data.settings) };
}

test("a new installation has not been asked and stays quiet", () => {
  const { flow, on } = fresh();
  expect(on()).toBe(false);
  expect(flow.view()).toMatchObject({ notifications: false, notificationsAsked: false });
});

test("turning notifications on from the Cockpit works on a new installation and shows one", () => {
  const { flow, on } = fresh();
  flow.change({ notifications: true });
  expect(on()).toBe(true);
  expect(flow.view()).toMatchObject({ notifications: true, notificationsAsked: true });
  expect(shown).toEqual(["notifications-on"]);
  flow.change({ notifications: true });
  expect(shown).toEqual(["notifications-on"]);
});

test("declining counts as an answer and shows nothing", () => {
  const { flow, on } = fresh();
  flow.change({ notifications: false });
  expect(on()).toBe(false);
  expect(flow.view()).toMatchObject({ notifications: false, notificationsAsked: true });
  expect(shown).toEqual([]);
});

test("another setting leaves the question open", () => {
  const { flow } = fresh();
  flow.change({ shareDiagnostics: true });
  expect(flow.view().notificationsAsked).toBe(false);
  expect(shown).toEqual([]);
});

test("the desktop window and the Cockpit give the same answer", () => {
  const { flow, on } = fresh();
  flow.answerNotifications(true);
  expect(on()).toBe(true);
  expect(shown).toEqual(["notifications-on"]);
});
