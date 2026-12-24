import { randomUUID } from "node:crypto";
import { backoffDelay } from "@shared/backoff.ts";
import type { DeviceCommand, DeviceResult, Heartbeat } from "@shared/device/protocol.ts";
import { DEFAULT_PARTITION } from "../shared/local/browser-runtime.ts";
import { COMPUTER_OFF, type ComputerSnapshot } from "../shared/local/computer-allowances.ts";
import { downloadWriteCommand } from "../shared/local/download-write.ts";
import {
  allowancesDigest,
  EMPTY_FILES_SNAPSHOT,
  type FilesSnapshot,
} from "../shared/local/files-allowances.ts";
import {
  browserPage,
  browserRunning,
  browserScreenshot,
  imageProgress,
  type LiveProgress,
  liveWires,
} from "../shared/local/live-progress.ts";
import {
  HEARTBEAT_INTERVAL_MS,
  personalCapabilities,
  type TakeoverStreamEvent,
} from "../shared/local/runner-channel.ts";
import { replayVerdict } from "../shared/local/runner-ledger.ts";
import {
  type MainToRunner,
  MainToRunnerSchema,
  type RunnerConfig,
  type RunnerState,
  type RunnerToMain,
} from "../shared/local/runner-port.ts";
import { type DeviceAdapter, routeCommands } from "./adapter.ts";
import { type BrowserCapability, createBrowserCapability } from "./browser/index.ts";
import { createLiveCapture } from "./browser/live-capture.ts";
import { createRemoteViewer, type RemoteViewer } from "./browser/remote-viewer.ts";
import type { Takeover } from "./browser/takeover.ts";
import { NoImageError, withTakeover } from "./browser/takeover-handover.ts";
import { ChannelError, createHttpChannel, type RunnerChannel } from "./channel.ts";
import { createComputerAdapter } from "./computer/driver.ts";
import { createFilesAdapter } from "./files/driver.ts";
import { cleanLeftovers } from "./files/leftovers.ts";
import { createHandover } from "./handover.ts";
import { createImporter } from "./importer.ts";
import { openLedger, type RunnerLedger } from "./ledger.ts";
import { createResultOutbox, type ResultOutbox } from "./outbox.ts";
import { createRunnerQueue, type RunnerQueue } from "./queue.ts";
import { createProblemReporter, type ReportPort } from "./report.ts";
import { abortableWait, createStopReporter, type StopReporter } from "./stop-report.ts";

export interface RunnerPort {
  postMessage(message: RunnerToMain): void;
  on(event: "message", listener: (event: { data: unknown }) => void): void;
}

export interface RunnerOptions {
  readonly exit?: () => void;
  readonly report?: ReportPort;
}

export function runRunner(port: RunnerPort, options: RunnerOptions = {}): void {
  const pending = new Map<string, (value: unknown) => void>();
  const problems =
    options.report ??
    createProblemReporter({
      now: Date.now,
      emit: (problem) => port.postMessage({ type: "problem", problem }),
    });

  function ask<T>(message: RunnerToMain & { request_id: string }): Promise<T> {
    return new Promise((resolve) => {
      pending.set(message.request_id, resolve as (value: unknown) => void);
      port.postMessage(message);
    });
  }

  function askUntil(
    message: RunnerToMain & { request_id: string },
    signal: AbortSignal,
  ): Promise<boolean> {
    if (signal.aborted) return Promise.resolve(false);
    return new Promise((resolve) => {
      const onAbort = () => {
        pending.delete(message.request_id);
        resolve(false);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      const settle = (value: unknown) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value === true);
      };
      ask<boolean>(message).then(settle, settle);
    });
  }

  function setState(state: RunnerState): void {
    port.postMessage({ type: "state", state });
  }

  let files: FilesSnapshot = EMPTY_FILES_SNAPSHOT;
  const volumes = new Map<number, string>();

  async function volumeId(path: string, dev: number): Promise<string> {
    const known = volumes.get(dev);
    if (known) return known;
    const asked = await Promise.race([
      ask<string | null>({ type: "volume", request_id: randomUUID(), path }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000)),
    ]);
    const id = asked ?? String(dev);
    if (asked) volumes.set(dev, asked);
    return id;
  }

  const trashFromRunner = (path: string) =>
    askUntil({ type: "trash", request_id: randomUUID(), path }, AbortSignal.timeout(30_000));

  let computer: ComputerSnapshot = COMPUTER_OFF;
  let liveSession: string | null = null;
  let control: { command_id: string; takeover: Takeover; remote: RemoteViewer } | null = null;

  function idleSeconds(signal: AbortSignal): Promise<number | null> {
    if (signal.aborted) return Promise.resolve(null);
    return Promise.race([
      ask<number | null>({ type: "idle_query", request_id: randomUUID() }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);
  }

  function sleep(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      if (signal.aborted) return resolve();
      const timer = setTimeout(done, ms);
      function done() {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      }
      signal.addEventListener("abort", done, { once: true });
    });
  }

  function filesFor(config: RunnerConfig): DeviceAdapter {
    return createFilesAdapter(
      {
        device_id: config.device_runner_id,
        snapshot: () => files,
        trash: (path) => trashFromRunner(path),
        volumeId,
        mark: (path) =>
          askUntil({ type: "mark", request_id: randomUUID(), path }, AbortSignal.timeout(10_000)),
        importer: createImporter({
          create: (body) => channelOf().createUpload(body),
          chunk: (id, n, bytes) => channelOf().putChunk(id, n, bytes),
          commit: (id, body) => channelOf().commitUpload(id, body),
          abort: (id) => channelOf().abortUpload(id),
        }),
        progress: (commandId, note) =>
          void channelOf()
            .progress(commandId, note.slice(0, 500))
            .catch(() => {}),
      },
      config.runner_version,
    );
  }

  function live(command: DeviceCommand, progress: LiveProgress): void {
    const next = liveWires(liveSession, command, progress);
    liveSession = next.session;
    for (const event of next.wires) port.postMessage({ type: "live", event });
  }

  const handover = createHandover("handover", live);

  function executeFor(
    config: RunnerConfig,
    filesAdapter: DeviceAdapter,
    handoverAdapter: DeviceAdapter,
    browser: BrowserCapability | null,
  ) {
    return routeCommands([
      filesAdapter,
      handoverAdapter,
      createComputerAdapter(
        {
          device_id: config.device_runner_id,
          snapshot: () => computer,
          idleSeconds,
          sleep,
          now: Date.now,
          progress: live,
          askToAllowApp: (app, signal) =>
            askUntil({ type: "ask_app", request_id: randomUUID(), ...app }, signal),
        },
        config.runner_version,
      ),
      ...(browser ? [browser.adapter] : []),
    ]);
  }

  interface Session {
    execute: (command: DeviceCommand, signal: AbortSignal) => Promise<DeviceResult>;
    commands: Map<string, DeviceCommand>;
    unsaved: Map<string, DeviceResult>;
    channel: RunnerChannel;
    ledger: RunnerLedger;
    queue: RunnerQueue;
    outbox: ResultOutbox;
    stops: StopReporter;
    abort: AbortController;
    browser: BrowserCapability | null;
  }

  let session: Session | null = null;

  function channelOf(): RunnerChannel {
    if (!session) throw new Error("The runner has no session.");
    return session.channel;
  }

  function heartbeatBody(config: RunnerConfig, generation: number): Heartbeat {
    return {
      generation,
      runner_version: config.runner_version,
      vault: config.vault,
      os: config.os,
      capabilities: config.capabilities,
      personal: personalCapabilities(config.capabilities, files.personal_enabled),
      permissions: computer.permissions,
      allowances_digest: allowancesDigest(config.device_runner_id, files),
    };
  }

  async function send(current: Session, commandId: string, result: DeviceResult): Promise<void> {
    try {
      await current.channel.result(commandId, result);
    } catch (error) {
      if (!(error instanceof ChannelError && error.status === 404)) throw error;
    }
    current.unsaved.delete(commandId);
    journal(() => current.ledger.delivered(commandId));
  }

  function journal(write: () => void): boolean {
    try {
      write();
      return true;
    } catch (error) {
      problems.failed("ledger", error);
      return false;
    }
  }

  async function report(current: Session, commandId: string, result: DeviceResult): Promise<void> {
    const command = current.commands.get(commandId) ?? null;
    current.commands.delete(commandId);
    if (!journal(() => current.ledger.remember(commandId, result, command)))
      current.unsaved.set(commandId, result);
    try {
      await send(current, commandId, result);
    } catch (error) {
      problems.failed("delivery", error);
      current.outbox.add(commandId);
    }
  }

  async function resend(current: Session, commandId: string): Promise<void> {
    const unsaved = current.unsaved.get(commandId);
    if (unsaved) return send(current, commandId, unsaved);
    const known = current.ledger.recall(commandId);
    if (!known) return;
    const result = known.replay
      ? replayVerdict(
          known.result,
          await current.execute(known.replay, AbortSignal.timeout(60_000)),
        )
      : known.result;
    await send(current, commandId, result);
  }

  async function claim(current: Session, commandId: string): Promise<void> {
    const command = await current.channel.claim(commandId);
    if (!command) return;
    current.commands.set(commandId, command);
    current.queue.submit(command);
  }

  function onAvailable(current: Session, commandId: string): void {
    if (current.unsaved.has(commandId) || current.ledger.recall(commandId))
      current.outbox.add(commandId);
    else claim(current, commandId).catch((error) => problems.failed("claim", error));
  }

  function onTakeover(event: TakeoverStreamEvent): void {
    if (control?.command_id !== event.command_id) return;
    const { remote } = control;
    if (event.type === "takeover.hand_back") handover.handBack(event.command_id);
    else if (event.type === "takeover.viewer")
      remote
        .join(event.viewer_id, event.public_key)
        .catch((error) => problems.failed("takeover", error));
    else
      remote
        .input(event.viewer_id, new Uint8Array(Buffer.from(event.sealed, "base64")))
        .catch((error) => problems.failed("takeover", error));
  }

  async function streamLoop(current: Session): Promise<void> {
    let attempt = 0;
    while (!current.abort.signal.aborted) {
      try {
        setState("connected");
        await current.channel.stream((event) => {
          attempt = 0;
          current.outbox.wake();
          if (event.type === "command.available") onAvailable(current, event.command_id);
          else if (event.type === "command.cancelled") current.queue.cancel(event.command_id);
          else if (event.type !== "runner.revoked") onTakeover(event);
          else {
            setState("revoked");
            current.queue.stop();
            current.abort.abort();
          }
        }, current.abort.signal);
      } catch (error) {
        if (current.abort.signal.aborted) return;
        if (error instanceof ChannelError && error.status === 403) {
          setState("revoked");
          current.abort.abort();
          return;
        }
      }
      if (current.abort.signal.aborted) return;
      setState("offline");
      await new Promise((resolve) => setTimeout(resolve, backoffDelay(attempt++, Math.random())));
    }
  }

  function start(config: RunnerConfig): void {
    if (session) return;
    files = config.files;
    computer = config.computer;
    const abort = new AbortController();
    const channel = createHttpChannel({
      origin: config.server_origin,
      deviceRunnerId: config.device_runner_id,
      sign: (assertion) =>
        ask<string | null>({ type: "sign_assertion", request_id: randomUUID(), assertion }),
      fetch,
      now: Date.now,
      locale: config.locale,
    });
    const ledger = openLedger(config.ledger_path, Date.now);
    const filesAdapter = filesFor(config);
    let page: string | null = null;
    const browser = config.browser
      ? createBrowserCapability({
          config: config.browser,
          onStep: (step) => {
            page = step.origin ?? page;
          },
          sink: {
            write: (input, signal) => filesAdapter.execute(downloadWriteCommand(input), signal),
          },
          tickets: { claim: (ticket) => channel.claimSecretTicket(ticket) },
        })
      : null;
    const capture = createLiveCapture({
      shoot: (command) => {
        const { partition } = Object(command.args) as { partition?: unknown };
        return browser === null
          ? Promise.resolve({ ok: false, reason: "unavailable" })
          : browser.adapter.capture(
              typeof partition === "string" ? partition : DEFAULT_PARTITION,
              abort.signal,
            );
      },
      emit: (command, image) =>
        live(
          command,
          image.ok ? imageProgress(image.png) : { type: "no_image", reason: image.reason },
        ),
      now: Date.now,
      later: (run, ms) => {
        const timer = setTimeout(run, ms);
        return () => clearTimeout(timer);
      },
    });
    const execute = executeFor(
      config,
      filesAdapter,
      browser === null
        ? handover.adapter
        : withTakeover({
            handover: handover.adapter,
            handedBack: async (partition, typed) => {
              await browser.adapter.handedBack(partition, typed);
              capture.handedBack();
            },
            pause: capture.pause,
            allowSitesOf: browser.adapter.allowSitesOf,
            takeover: browser.takeover,
            opened: (command_id, takeover) => {
              control = {
                command_id,
                takeover,
                remote: createRemoteViewer({
                  command_id,
                  accept: (viewer, key) => channel.acceptTakeover(command_id, viewer, key),
                  send: (viewer, sealed) => channel.takeoverFrame(command_id, viewer, sealed),
                  input: (input) => takeover.input(input),
                  failed: (error) => problems.failed("takeover", error),
                }),
              };
            },
            closed: () => {
              control?.remote.end();
              control = null;
            },
            frame: (command_id, frame) => {
              port.postMessage({ type: "takeover_frame", command_id, frame });
              if (control?.command_id === command_id) control.remote.frame(frame);
            },
            unavailable: (command) => {
              problems.failed("takeover", new NoImageError());
              live(command, { type: "no_image", reason: "unavailable" });
            },
            endUnavailable: (command_id) => handover.unavailable(command_id),
          }),
      browser && {
        ...browser,
        adapter: {
          ...browser.adapter,
          async execute(command, signal) {
            await capture.pause();
            if (signal.aborted) return { status: "stopped" };
            live(command, browserRunning(command, page));
            const result = await browser.adapter.execute(command, signal);
            const shown = browserPage(result);
            if (shown) live(command, shown);
            const shot = browserScreenshot(result);
            if (shot) live(command, shot);
            live(command, { type: "result", result });
            capture.after(command, result);
            return result;
          },
        },
      },
    );
    const tracked: typeof execute = async (command, signal) => {
      port.postMessage({ type: "busy", command_id: command.command_id, busy: true });
      try {
        return await execute(command, signal);
      } finally {
        port.postMessage({ type: "busy", command_id: command.command_id, busy: false });
      }
    };
    const current: Session = {
      execute: tracked,
      commands: new Map(),
      unsaved: new Map(),
      channel,
      ledger,
      abort,
      browser,
      outbox: createResultOutbox({
        deliver: (commandId) => resend(current, commandId),
        failed: (error) => problems.failed("delivery", error),
        wait: abortableWait,
        jitter: Math.random,
      }),
      stops: createStopReporter({
        send: (stopReport) => channel.reportStop(stopReport),
        acknowledged: (generation) => port.postMessage({ type: "stop_reported", generation }),
        wait: abortableWait,
        jitter: Math.random,
      }),
      queue: createRunnerQueue({
        generation: config.generation,
        execute: tracked,
        now: Date.now,
        settle: (settled) =>
          report(current, settled.command_id, settled.result).catch((error) =>
            problems.failed("delivery", error),
          ),
      }),
    };
    session = current;
    setState("starting");
    if (config.unreported_stop) current.stops.report(config.unreported_stop);
    for (const commandId of ledger.undelivered()) current.outbox.add(commandId);
    const beat = () =>
      void channel.heartbeat(heartbeatBody(config, current.queue.generation())).then(
        () => current.outbox.wake(),
        () => {},
      );
    beat();
    const timer = setInterval(beat, HEARTBEAT_INTERVAL_MS);
    abort.signal.addEventListener("abort", () => {
      clearInterval(timer);
      current.stops.close();
      current.outbox.close();
    });
    streamLoop(current).catch(() => setState("offline"));
    void cleanLeftovers(files, { now: Date.now, trash: trashFromRunner }).catch(() => {});
  }

  function handle(message: MainToRunner): void {
    if (message.type === "start") {
      start(message.config);
      return;
    }
    if (message.type === "stop") {
      liveSession = null;
      handover.stop();
      session?.queue.stop(message.report.generation);
      session?.browser?.stop().catch(() => {});
      session?.stops.report(message.report);
      setState("stopped");
      return;
    }
    if (message.type === "shutdown") {
      session?.queue.stop();
      session?.abort.abort();
      const exit = options.exit ?? (() => process.exit(0));
      (session?.browser?.close() ?? Promise.resolve()).then(exit, exit);
      return;
    }
    if (message.type === "allowances") {
      files = message.files;
      volumes.clear();
      return;
    }
    if (message.type === "sites") {
      session?.browser?.setSites(message.sites);
      return;
    }
    if (message.type === "computer") {
      computer = message.computer;
      return;
    }
    if (message.type === "hand_back") {
      handover.handBack(message.command_id);
      return;
    }
    if (message.type === "takeover_input") {
      if (control?.command_id === message.command_id) control.takeover.input(message.input);
      return;
    }
    if (message.type === "idle") pending.get(message.request_id)?.(message.seconds);
    if (message.type === "signed") pending.get(message.request_id)?.(message.signature);
    if (message.type === "trashed" || message.type === "marked" || message.type === "app_answer")
      pending.get(message.request_id)?.(message.ok);
    if (message.type === "volume_id") pending.get(message.request_id)?.(message.volume_id);
    pending.delete(message.request_id);
  }

  port.on("message", (event) => {
    const parsed = MainToRunnerSchema.safeParse(event.data);
    if (parsed.success) handle(parsed.data);
  });
  port.postMessage({ type: "ready" });
}
