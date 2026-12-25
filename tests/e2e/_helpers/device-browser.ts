import { type BrowserPlace, browserPlaceOf } from "@shared/device/browser.ts";
import type { DeviceCommand, DeviceResult } from "@shared/device/protocol.ts";
import { RUNNER_ROUTES } from "@shared/device/runner-wire.ts";
import { createSseParser } from "@shared/sse.ts";
import type { Browser, BrowserContext, Page } from "playwright";
import {
  createRemoteViewer,
  type RemoteViewer,
} from "../../../apps/desktop/src/runner/browser/remote-viewer.ts";
import { call, type Runner } from "../../../apps/engine/src/http/tests/device-runner-fixtures.ts";

const FRAME_MS = 100;
const VIEW = { width: 960, height: 600 } as const;

export interface SeenCommand {
  readonly kind: string;
  readonly place: BrowserPlace;
}

export interface DeviceBrowser {
  readonly seen: readonly SeenCommand[];
  stop(): Promise<void>;
}

interface Control {
  readonly command_id: string;
  readonly viewer: RemoteViewer;
  readonly end: (result: DeviceResult) => void;
}

async function described(page: Page): Promise<DeviceResult> {
  const lines = await page.evaluate(() =>
    [...document.querySelectorAll("h1, p, li, a, button")].map((node, index) => {
      const role = { A: "link", BUTTON: "button", H1: "heading" }[node.tagName] ?? "listitem";
      return `- ${role} ${JSON.stringify(node.textContent?.trim() ?? "")} [ref=e${index + 1}]`;
    }),
  );
  const url = page.url();
  return {
    status: "done",
    output: {
      step: { origin: new URL(url).origin },
      url,
      title: await page.title(),
      snapshot: lines.join("\n"),
    },
    evidence: {},
  };
}

export async function startDeviceBrowser(
  browser: Browser,
  runner: Runner,
  base_url: string,
): Promise<DeviceBrowser> {
  const profiles = new Map<string, Promise<BrowserContext>>();
  const tabs = new Map<string, Promise<Page>>();
  const seen: SeenCommand[] = [];
  const problems: unknown[] = [];
  const cancelled = new Set<string>();
  const closing = new AbortController();
  let control: Control | null = null;
  let queue: Promise<void> = Promise.resolve();

  const tabOf = (place: BrowserPlace): Promise<Page> => {
    const key = `${place.profile}/${place.tab}`;
    const known = tabs.get(key);
    if (known) return known;
    const profile = profiles.get(place.profile) ?? browser.newContext({ viewport: VIEW });
    profiles.set(place.profile, profile);
    const tab = profile.then((context) => context.newPage());
    tabs.set(key, tab);
    return tab;
  };

  const handOver = async (command_id: string, page: Page): Promise<DeviceResult> => {
    let seq = 0;
    let shown = "";
    const show = async () => {
      const image = await page.screenshot({ type: "jpeg", quality: 60 }).catch(() => null);
      const next = image?.toString("base64") ?? shown;
      if (image === null || next === shown) return;
      shown = next;
      viewer.frame({ seq: ++seq, jpeg: new Uint8Array(image), ...VIEW, url: page.url() });
    };
    const viewer = createRemoteViewer({
      command_id,
      accept: async (viewer_id, public_key) =>
        (
          await call(runner, "POST", RUNNER_ROUTES.takeoverAccept(command_id), {
            viewer_id,
            public_key,
          })
        ).ok,
      send: async (viewer_id, sealed) =>
        (
          await call(
            runner,
            "POST",
            RUNNER_ROUTES.takeoverFrame(command_id, viewer_id),
            undefined,
            sealed,
          )
        ).ok,
      input: (input) => {
        if (input.type !== "pointer" || input.action !== "up") return;
        page.mouse
          .click(input.x * VIEW.width, input.y * VIEW.height)
          .catch((error) => problems.push(error));
      },
      failed: (error) => problems.push(error),
    });
    const { promise, resolve } = Promise.withResolvers<DeviceResult>();
    control = { command_id, viewer, end: resolve };
    if (cancelled.has(command_id)) resolve({ status: "stopped" });
    let watching = true;
    const frames = (async () => {
      while (watching) {
        await show();
        await Bun.sleep(FRAME_MS);
      }
    })();
    try {
      return await promise;
    } finally {
      watching = false;
      await frames;
      control = null;
      viewer.end();
    }
  };

  const run = async (command_id: string) => {
    if (cancelled.has(command_id)) return;
    const claimed = await call(runner, "POST", RUNNER_ROUTES.claim(command_id), {});
    if (!claimed.ok) return;
    const command = (await claimed.json()) as DeviceCommand;
    const args = command.args as { url?: string; partition?: string };
    const place = browserPlaceOf(args.partition ?? "default");
    seen.push({ kind: command.kind, place });
    const page = await tabOf(place);
    if (command.kind === "browser.open") await page.goto(args.url ?? "");
    const result =
      command.kind === "browser.handover"
        ? await handOver(command_id, page)
        : await described(page);
    const reported = await call(runner, "POST", RUNNER_ROUTES.result(command_id), result);
    if (!reported.ok && !cancelled.has(command_id))
      throw new Error(`${command.kind} result: ${reported.status} ${await reported.text()}`);
  };

  const receive = async (event: string, data: Record<string, string>) => {
    const command_id = data.command_id ?? "";
    const own = control?.command_id === command_id ? control : null;
    if (event === "command.available")
      queue = queue.then(() => run(command_id)).catch((error) => void problems.push(error));
    else if (event === "command.cancelled") {
      cancelled.add(command_id);
      own?.end({ status: "stopped" });
    } else if (event === "takeover.hand_back")
      own?.end({ status: "done", output: { handed_back: true }, evidence: {} });
    else if (event === "takeover.viewer")
      own?.viewer
        .join(data.viewer_id ?? "", data.public_key ?? "")
        .catch((error) => problems.push(error));
    else if (event === "takeover.input")
      await own?.viewer.input(
        data.viewer_id ?? "",
        new Uint8Array(Buffer.from(data.sealed ?? "", "base64")),
      );
  };

  const beat = async () => {
    const response = await call(runner, "POST", RUNNER_ROUTES.heartbeat, {
      runner_version: "14.19.0",
      os: "darwin",
      capabilities: ["browser"],
      personal: ["browser"],
      permissions: {},
      allowances_digest: "x",
      generation: 0,
    });
    if (!response.ok) throw new Error(`heartbeat: ${response.status} ${await response.text()}`);
  };
  await beat();
  const beating = setInterval(() => void beat().catch((e) => problems.push(e)), 10_000);

  const response = await fetch(`${base_url}${RUNNER_ROUTES.stream}`, {
    headers: { authorization: `Bearer ${runner.token}`, accept: "text/event-stream" },
    signal: closing.signal,
  });
  if (!response.ok || !response.body) throw new Error(`device stream: ${response.status}`);
  const reader = response.body.getReader();
  const listening = (async () => {
    const parse = createSseParser();
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      for (const frame of parse(decoder.decode(value, { stream: true })))
        await receive(frame.event ?? "", JSON.parse(frame.data || "{}"));
    }
  })().catch((error) => {
    if (!closing.signal.aborted) problems.push(error);
  });

  return {
    seen,
    async stop() {
      clearInterval(beating);
      closing.abort();
      control?.end({ status: "stopped" });
      await listening;
      await queue;
      for (const profile of profiles.values()) await (await profile).close();
      if (problems.length > 0) throw new AggregateError(problems, "the test device had problems");
    },
  };
}
