import { beforeEach, describe, expect, mock, test } from "bun:test";

mock.module("electron", () => ({
  BrowserWindow: class {},
  ipcMain: { handle: () => {} },
  nativeTheme: { shouldUseDarkColors: false },
  screen: {},
}));
mock.module("./windows.ts", () => ({ PATHS: {} }));
mock.module("./hardening.ts", () => ({
  guardWebContents: () => {},
  securePreferences: () => ({}),
}));

const { ShellUi } = await import("./shell-ui.ts");
const { EMPTY_OUTBOX } = await import("../shared/note-outbox.ts");
type Hooks = ConstructorParameters<typeof ShellUi>[0];
type Outbox = import("../shared/note-outbox.ts").Outbox;
type IntakeNote = import("../shared/quick-capture-model.ts").IntakeNote;

interface Probe {
  sendNote(text: string): Promise<void>;
  capture: { phase: string };
}

let online = false;
let owner: string | null = "owner-a";
let broken = false;
let posted: IntakeNote[] = [];
let errors: string[] = [];
let outbox: { entries: Outbox; save(change: (entries: Outbox) => Outbox): unknown };

function shellUi() {
  const ui = new ShellUi({
    locale: () => "en",
    online: () => online,
    workspace: () => ({
      createNote: async (note: IntakeNote) => {
        posted.push(note);
        return `item-${posted.length}`;
      },
    }),
    owner: () => owner,
    outbox,
    render: () => {},
    cockpitWindow: () => null,
    openCockpit: () => {},
    reloadCockpit: () => {},
    notify: () => {},
    openExternal: () => {},
    onError: (scope: string) => errors.push(scope),
  } as unknown as Hooks);
  return { ui, probe: ui as unknown as Probe };
}

beforeEach(() => {
  online = false;
  owner = "owner-a";
  broken = false;
  posted = [];
  errors = [];
  outbox = {
    entries: EMPTY_OUTBOX,
    save(change) {
      if (broken) return { ok: false, error: new Error("EEXIST") };
      this.entries = change(this.entries);
      return { ok: true };
    },
  };
});

describe("bug #1621: one capture is delivered once", () => {
  test("submitting the same draft twice offline queues one note", async () => {
    const { ui, probe } = shellUi();
    await probe.sendNote("one");
    await probe.sendNote("one");
    expect(probe.capture.phase).toBe("queued");
    expect(ui.waiting()).toBe(1);
    online = true;
    await ui.flushQueued();
    expect(posted.map((note) => note.body)).toEqual(["one"]);
  });

  test("submitting the same draft twice online posts it once", async () => {
    online = true;
    const { probe } = shellUi();
    await probe.sendNote("one");
    await probe.sendNote("one");
    expect(posted).toHaveLength(1);
  });
});

describe("bug #1621: only a note on disk counts as saved", () => {
  test("a failed write keeps the draft open for another try", async () => {
    broken = true;
    const { ui, probe } = shellUi();
    await probe.sendNote("one");
    expect(probe.capture.phase).toBe("unsaved");
    expect(ui.waiting()).toBe(0);
    expect(errors).toEqual(["capture.queue"]);
    broken = false;
    await probe.sendNote("one");
    expect(probe.capture.phase).toBe("queued");
    expect(ui.waiting()).toBe(1);
  });
});

describe("bug #1621: a note waits only for the sign-in that captured it", () => {
  test("another sign-in neither sees nor sends it, and a sign-out discards it", async () => {
    const { ui, probe } = shellUi();
    await probe.sendNote("one");
    expect(ui.waiting()).toBe(1);
    owner = "owner-b";
    online = true;
    expect(ui.waiting()).toBe(0);
    await ui.flushQueued();
    expect(posted).toEqual([]);
    ui.keepNotesOf(["owner-b"]);
    expect(outbox.entries).toEqual([]);
  });
});
