import { expect, mock, test } from "bun:test";

mock.module("electron", () => ({
  app: { getVersion: () => "14.4.0", isPackaged: false },
  net: { fetch: async () => Response.error() },
  Notification: class {},
}));
mock.module("./channel.ts", () => ({ CHANNEL: { scheme: "subkit", channel: "development" } }));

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
