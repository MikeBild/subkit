import { beforeEach, expect, mock, test } from "bun:test";

const opened: string[] = [];
const logged: string[] = [];
let refuse = false;
mock.module("electron", () => ({
  shell: {
    openExternal: async (url: string) => {
      opened.push(url);
      if (refuse) throw new Error("refused");
    },
  },
}));
mock.module("./app-log.ts", () => ({ appLog: { warn: (event: string) => logged.push(event) } }));

const { NOTIFICATION_SETTINGS_URL, openNotificationSettings } = await import(
  "./notification-settings.ts"
);

beforeEach(() => {
  opened.length = 0;
  logged.length = 0;
  refuse = false;
});

test("macOS opens its notification settings, other systems open nothing", async () => {
  await openNotificationSettings("darwin");
  await openNotificationSettings("win32");
  expect(opened).toEqual([NOTIFICATION_SETTINGS_URL]);
  expect(logged).toEqual([]);
});

test("a refused settings page is logged and breaks nothing", async () => {
  refuse = true;
  await openNotificationSettings("darwin");
  expect(logged).toEqual(["notifications.settings_failed"]);
});
