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
    ui.discardNotesOf(["owner-a"]);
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

interface Notified {
  body: string;
  href: string | undefined;
  click: () => void;
}

function observedShellUi() {
  const notified: Notified[] = [];
  const opened: string[] = [];
  const ui = new ShellUi({
    locale: () => "en",
    online: () => online,
    workspace: () => (owner ? { createNote: (note: IntakeNote) => createNote(note) } : null),
    owner: () => owner,
    outbox,
    render: () => {},
    cockpitWindow: () => null,
    openCockpit: (href: string) => opened.push(href),
    reloadCockpit: () => {},
    notify: (content: { body?: string; href?: string }, click: () => void) =>
      notified.push({ body: content.body ?? "", href: content.href, click }),
    openExternal: () => {},
    onError: (scope: string) => errors.push(scope),
  } as unknown as Hooks);
  const probe = ui as unknown as Probe & {
    state(view: string): { signedIn: boolean; capture: { phase: string } };
  };
  return { ui, probe, notified, opened };
}

function idempotentServer() {
  const items = new Map<string, string>();
  const store = (note: IntakeNote) => {
    posted.push(note);
    const known = items.get(note.client_request_id);
    if (known) return known;
    const id = `item-${items.size + 1}`;
    items.set(note.client_request_id, id);
    return id;
  };
  return { items, store };
}

describe("bug #1621: a retried draft keeps its request", () => {
  test("a lost response retried offline from the same draft leaves one Inbox item", async () => {
    online = true;
    const server = idempotentServer();
    let lose = true;
    createNote = async (note) => {
      const id = server.store(note);
      if (lose) {
        lose = false;
        throw new TypeError("fetch failed");
      }
      return id;
    };
    const { ui, probe } = shellUi();
    ui.openCapture();
    await send(probe, "lost response");
    expect(probe.capture.phase).toBe("failed");
    online = false;
    await send(probe, "lost response");
    expect(probe.capture.phase).toBe("queued");
    online = true;
    await ui.flushQueued();
    await ui.flushQueued();
    expect(ui.waiting()).toBe(0);
    expect(server.items.size).toBe(1);
    expect(new Set(posted.map((note) => note.client_request_id)).size).toBe(1);
    expect(new Set(posted.map((note) => note.captured_at)).size).toBe(1);
  });

  test("a failed draft retried online reuses its request", async () => {
    online = true;
    const server = idempotentServer();
    let fail = true;
    createNote = async (note) => {
      const id = server.store(note);
      if (fail) {
        fail = false;
        throw new Error("502");
      }
      return id;
    };
    const { ui, probe } = shellUi();
    ui.openCapture();
    await send(probe, "retry me");
    await send(probe, "retry me");
    expect(probe.capture.phase).toBe("sent");
    expect(server.items.size).toBe(1);
  });

  test("a changed draft after a failure is a new note", async () => {
    online = true;
    const server = idempotentServer();
    let lose = true;
    createNote = async (note) => {
      const id = server.store(note);
      if (lose) {
        lose = false;
        throw new TypeError("fetch failed");
      }
      return id;
    };
    const { ui, probe } = shellUi();
    ui.openCapture();
    await send(probe, "first");
    await send(probe, "first, edited");
    expect(server.items.size).toBe(2);
  });

  test("the same text in a new capture is a new note", async () => {
    online = true;
    const server = idempotentServer();
    createNote = async (note) => server.store(note);
    const { ui, probe } = shellUi();
    ui.openCapture();
    await send(probe, "again");
    FakeWindow.all[0]?.close();
    ui.openCapture();
    await send(probe, "again");
    expect(server.items.size).toBe(2);
  });
});

describe("bug #1621: a late completion stays with its sign-in", () => {
  const held = () => {
    let resolve: (id: string) => void = () => {};
    createNote = () =>
      new Promise<string>((done) => {
        resolve = done;
      });
    return (id: string) => resolve(id);
  };

  test("a queued note of A delivered after B signed in shows B no title and opens nothing", async () => {
    const { ui, probe, notified, opened } = observedShellUi();
    await send(probe, "private title from A");
    online = true;
    const resolve = held();
    const flushing = ui.flushQueued();
    ui.discardNotesOf(["owner-a"]);
    owner = "owner-b";
    resolve("A-item");
    await flushing;
    expect(notified).toEqual([]);
    for (const entry of notified) entry.click();
    expect(opened).toEqual([]);
  });

  test("an online send of A completed after B signed in shows B no title", async () => {
    online = true;
    const resolve = held();
    const { ui, probe, notified } = observedShellUi();
    ui.openCapture();
    const pending = send(probe, "private title from A");
    owner = "owner-b";
    resolve("A-item");
    await pending;
    expect(notified).toEqual([]);
  });

  test("a notification click after the sign-in changed opens nothing", async () => {
    online = true;
    const { ui, probe, notified, opened } = observedShellUi();
    ui.openCapture();
    await send(probe, "note of A");
    expect(notified.map((entry) => entry.body)).toEqual(["note of A"]);
    owner = "owner-b";
    notified[0]?.click();
    expect(opened).toEqual([]);
    owner = "owner-a";
    notified[0]?.click();
    expect(opened).toEqual(["/intake/item-1"]);
  });
});

describe("bug #1621: a capture without a sign-in says so", () => {
  test("revocation before submission marks the capture signed out", async () => {
    const { ui, probe } = observedShellUi();
    ui.openCapture();
    expect(probe.state("capture").signedIn).toBe(true);
    owner = null;
    expect(probe.state("capture").signedIn).toBe(false);
    await send(probe, "too late");
    expect(outbox.entries).toEqual([]);
  });
});
