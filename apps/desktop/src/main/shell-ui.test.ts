import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

class FakeWindow {
  static all: FakeWindow[] = [];
  private readonly listeners = new Map<string, (() => void)[]>();
  destroyed = false;
  readonly webContents = { send: () => {} };
  constructor() {
    FakeWindow.all.push(this);
  }
  on(event: string, listener: () => void) {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
  }
  once(event: string, listener: () => void) {
    this.on(event, listener);
  }
  removeListener() {}
  loadURL() {
    return Promise.resolve();
  }
  isDestroyed() {
    return this.destroyed;
  }
  isVisible() {
    return !this.destroyed;
  }
  focus() {}
  show() {}
  close() {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const listener of this.listeners.get("closed") ?? []) listener();
  }
}

mock.module("electron", () => ({
  BrowserWindow: FakeWindow,
  ipcMain: { handle: () => {} },
  nativeTheme: { shouldUseDarkColors: false },
  screen: {
    getCursorScreenPoint: () => ({ x: 0, y: 0 }),
    getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1440, height: 900 } }),
  },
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
  sendNote(text: string, captureId?: unknown): Promise<void>;
  capture: { phase: string; id: number };
}

let online = false;
let owner: string | null = "owner-a";
let broken = false;
let posted: IntakeNote[] = [];
let errors: string[] = [];
let createNote: (note: IntakeNote) => Promise<string>;
let timers: (() => void)[] = [];
const realSetTimeout = globalThis.setTimeout;
let outbox: { entries: Outbox; save(change: (entries: Outbox) => Outbox): unknown };

function shellUi() {
  const ui = new ShellUi({
    locale: () => "en",
    online: () => online,
    workspace: () => ({
      createNote: (note: IntakeNote) => createNote(note),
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

const send = (probe: Probe, text: string) => probe.sendNote(text, probe.capture.id);

function runTimers() {
  for (const timer of timers.splice(0)) timer();
}

afterEach(() => {
  globalThis.setTimeout = realSetTimeout;
});

beforeEach(() => {
  FakeWindow.all = [];
  timers = [];
  globalThis.setTimeout = ((callback: () => void) => {
    timers.push(callback);
    return 0;
  }) as unknown as typeof setTimeout;
  createNote = async (note) => {
    posted.push(note);
    return `item-${posted.length}`;
  };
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
    await send(probe, "one");
    await send(probe, "one");
    expect(probe.capture.phase).toBe("queued");
    expect(ui.waiting()).toBe(1);
    online = true;
    await ui.flushQueued();
    expect(posted.map((note) => note.body)).toEqual(["one"]);
  });

  test("submitting the same draft twice online posts it once", async () => {
    online = true;
    const { probe } = shellUi();
    await send(probe, "one");
    await send(probe, "one");
    expect(posted).toHaveLength(1);
  });
});

describe("bug #1621: only a note on disk counts as saved", () => {
  test("a failed write keeps the draft open for another try", async () => {
    broken = true;
    const { ui, probe } = shellUi();
    await send(probe, "one");
    expect(probe.capture.phase).toBe("unsaved");
    expect(ui.waiting()).toBe(0);
    expect(errors).toEqual(["capture.queue"]);
    broken = false;
    await send(probe, "one");
    expect(probe.capture.phase).toBe("queued");
    expect(ui.waiting()).toBe(1);
  });
});

describe("bug #1621: a note waits only for the sign-in that captured it", () => {
  test("another sign-in neither sees nor sends it, and a sign-out discards it", async () => {
    const { ui, probe } = shellUi();
    await send(probe, "one");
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

describe("bug #1621: a submitted draft stays submitted until a new capture opens", () => {
  test("reopening Quick note after a queued capture starts a new capture and refuses the old draft", async () => {
    const { ui, probe } = shellUi();
    ui.openCapture();
    const first = probe.capture.id;
    await send(probe, "same draft");
    expect(probe.capture.phase).toBe("queued");
    ui.openCapture();
    expect(probe.capture.phase).toBe("editing");
    expect(probe.capture.id).not.toBe(first);
    await probe.sendNote("same draft", first);
    expect(ui.waiting()).toBe(1);
    online = true;
    await ui.flushQueued();
    expect(posted.map((note) => note.body)).toEqual(["same draft"]);
  });

  test("a draft without the current capture id is refused", async () => {
    const { ui, probe } = shellUi();
    ui.openCapture();
    await probe.sendNote("one");
    await probe.sendNote("one", probe.capture.id + 1);
    expect(ui.waiting()).toBe(0);
  });
});

describe("bug #1621: the confirmation timer closes only its own capture", () => {
  test("a capture opened after closing the confirmation stays open", async () => {
    const { ui, probe } = shellUi();
    ui.openCapture();
    await send(probe, "one");
    FakeWindow.all[0]?.close();
    ui.openCapture();
    const next = FakeWindow.all[1];
    expect(next).toBeDefined();
    runTimers();
    expect(next?.isDestroyed()).toBe(false);
  });

  test("a capture reopened in the confirmation window stays open", async () => {
    const { ui, probe } = shellUi();
    ui.openCapture();
    await send(probe, "one");
    ui.openCapture();
    runTimers();
    expect(FakeWindow.all).toHaveLength(1);
    expect(FakeWindow.all[0]?.isDestroyed()).toBe(false);
  });

  test("an online confirmation closes its capture after the delay", async () => {
    online = true;
    const { ui, probe } = shellUi();
    ui.openCapture();
    await send(probe, "one");
    expect(probe.capture.phase).toBe("sent");
    runTimers();
    expect(FakeWindow.all[0]?.isDestroyed()).toBe(true);
  });

  test("a sent capture closed early does not close the next one", async () => {
    online = true;
    const { ui, probe } = shellUi();
    ui.openCapture();
    await send(probe, "one");
    FakeWindow.all[0]?.close();
    ui.openCapture();
    runTimers();
    expect(FakeWindow.all[1]?.isDestroyed()).toBe(false);
  });
});

describe("bug #1621: a send that fails after the sign-in ended saves nothing", () => {
  test("revocation during a pending send keeps the note off disk and says so", async () => {
    online = true;
    let reject: (error: Error) => void = () => {};
    createNote = () =>
      new Promise<string>((_, fail) => {
        reject = fail;
      });
    const { ui, probe } = shellUi();
    ui.openCapture();
    const pending = send(probe, "private");
    online = false;
    owner = null;
    reject(new Error("401"));
    await pending;
    expect(outbox.entries).toEqual([]);
    expect(probe.capture.phase).toBe("signedOut");
    expect(ui.waiting()).toBe(0);
  });

  test("a different sign-in after the send started does not take over the note", async () => {
    online = true;
    let reject: (error: Error) => void = () => {};
    createNote = () =>
      new Promise<string>((_, fail) => {
        reject = fail;
      });
    const { probe } = shellUi();
    const pending = send(probe, "private");
    online = false;
    owner = "owner-b";
    reject(new TypeError("fetch failed"));
    await pending;
    expect(outbox.entries).toEqual([]);
    expect(probe.capture.phase).toBe("signedOut");
  });

  test("a send that fails offline for the same sign-in is still queued", async () => {
    online = true;
    let reject: (error: Error) => void = () => {};
    createNote = () =>
      new Promise<string>((_, fail) => {
        reject = fail;
      });
    const { ui, probe } = shellUi();
    const pending = send(probe, "kept");
    online = false;
    reject(new TypeError("fetch failed"));
    await pending;
    expect(probe.capture.phase).toBe("queued");
    expect(ui.waiting()).toBe(1);
  });
});
