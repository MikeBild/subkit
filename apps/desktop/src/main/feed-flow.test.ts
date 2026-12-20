import { expect, mock, test } from "bun:test";

mock.module("electron", () => ({
  app: { getVersion: () => "14.4.0", isPackaged: false },
  net: { fetch: async () => Response.error() },
  Notification: class {},
}));
mock.module("./channel.ts", () => ({ CHANNEL: { scheme: "subkit", channel: "development" } }));
const shown: string[] = [];
mock.module("./notify.ts", () => ({
  showNotification: (content: { id: string }) => shown.push(content.id),
}));

const { FeedFlow } = await import("./feed-flow.ts");
const { INITIAL_SESSION } = await import("../shared/shell-session.ts");
type Core = ConstructorParameters<typeof FeedFlow>[0];

test("a completed refresh from another profile cannot change the active tray count", () => {
  let rendered = 0;
  const core = {
    store: {
      data: {
        activeProfileId: "workspace-b",
        settings: { notifications: false },
      },
    },
    state: { ...INITIAL_SESSION, count: 1 },
    render: () => rendered++,
  } as unknown as Core;
  const flow = new FeedFlow(core);
  const onItems = (
    flow as unknown as {
      onItems(profileId: string, items: [], notify: [], summary: boolean): void;
    }
  ).onItems.bind(flow);

  onItems("workspace-a", [], [], false);

  expect(core.state.count).toBe(1);
  expect(rendered).toBe(0);
});

test("the tray counts the same needs-you entries as the cockpit badge", () => {
  const core = {
    store: { data: { activeProfileId: "workspace-a", settings: { notifications: false } } },
    state: { ...INITIAL_SESSION },
    locale: () => "de",
    render: () => {},
  } as unknown as Core;
  const flow = new FeedFlow(core);
  const onItems = (
    flow as unknown as {
      onItems(profileId: string, items: unknown[], notify: [], summary: boolean): void;
    }
  ).onItems.bind(flow);
  const entry = (id: string, kind: string, subject: string) => ({
    id,
    kind,
    class: "failing",
    severity: "urgent",
    subject: { kind: "connector", id: subject },
    subjectName: null,
    reason: "degraded",
    actions: [],
  });

  onItems(
    "workspace-a",
    [
      entry("connector:1", "connector", "1"),
      entry("connector:1#reauth", "connector", "1"),
      entry("connector:2", "connector", "2"),
      entry("pair:3", "pair_approval_waiting", "3"),
    ],
    [],
    false,
  );

  expect(core.state.count).toBe(2);
});

test("a status notice is delivered only after someone opted in to notifications", () => {
  const settings = { notifications: true, notificationsAsked: false };
  const core = {
    store: { data: { activeProfileId: "workspace-a", settings } },
    pause: { muted: () => false, paused: () => false },
  } as unknown as Core;
  const flow = new FeedFlow(core);
  const notice = {
    notification: {
      id: "notice",
      title: "",
      body: "",
      silent: true,
      urgency: "normal",
      href: null,
    },
    target: "cockpit",
  } as unknown as Parameters<typeof flow.announce>[0];
  shown.length = 0;

  flow.announce(notice);
  expect(shown).toEqual([]);

  settings.notificationsAsked = true;
  flow.announce(notice);
  expect(shown).toEqual(["notice"]);

  settings.notifications = false;
  flow.announce(notice);
  expect(shown).toEqual(["notice"]);
});
