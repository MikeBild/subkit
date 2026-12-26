import { execFile } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  type BrowserLayout,
  browserMain,
  browserProcesses,
  devtoolsAddress,
  type ProcessRow,
  parsePidFile,
  parseProcessTable,
  profileDir,
  STOP_CLOSE_MS,
  STOP_SAVE_MS,
  sessionName,
} from "../../shared/local/browser-runtime.ts";
import type { AgentBrowserClient } from "./agent-browser.ts";

export interface TeardownDeps {
  readText(path: string): Promise<string | null>;
  processes(): Promise<ProcessRow[]>;
  kill(target: number): void;
  requestClose(address: string): void;
  running(pid: number): boolean;
  remove(path: string): Promise<void>;
}

export const systemTeardown: TeardownDeps = {
  readText: (path) => readFile(path, "utf8").catch(() => null),
  processes: () =>
    new Promise((resolve) => {
      execFile(
        "/bin/ps",
        ["-axww", "-o", "pid=,pgid=,command="],
        { maxBuffer: 16 << 20 },
        (error, stdout) => resolve(error ? [] : parseProcessTable(stdout)),
      );
    }),
  kill(target) {
    try {
      process.kill(target, "SIGKILL");
    } catch {}
  },
  requestClose(address) {
    try {
      const socket = new WebSocket(address);
      socket.addEventListener("open", () =>
        socket.send(JSON.stringify({ id: 1, method: "Browser.close" })),
      );
      socket.addEventListener("error", () => undefined);
    } catch {}
  },
  running(pid) {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  },
  remove: (path) => rm(path, { force: true }).catch(() => {}),
};

async function saveAndQuit(browser: number, address: string, deps: TeardownDeps): Promise<void> {
  deps.requestClose(address);
  const until = Date.now() + STOP_SAVE_MS;
  while (deps.running(browser) && Date.now() < until)
    await new Promise((resolve) => setTimeout(resolve, 20));
}

export async function killBrowserSession(
  layout: BrowserLayout,
  partition: string,
  deps: TeardownDeps = systemTeardown,
): Promise<number[]> {
  const pidFile = join(layout.sockets, `${sessionName(partition)}.pid`);
  const [pidText, rows] = await Promise.all([deps.readText(pidFile), deps.processes()]);
  const profile = profileDir(layout, partition);
  const daemon = parsePidFile(pidText ?? "");
  const targets = browserProcesses(rows, { profile, daemon, self: process.pid });
  if (daemon !== null && targets.includes(daemon)) deps.kill(daemon);
  const main = browserMain(rows, profile);
  const address = devtoolsAddress((await deps.readText(join(profile, "DevToolsActivePort"))) ?? "");
  if (main !== null && address !== null) await saveAndQuit(main, address, deps);
  for (const target of targets) deps.kill(target);
  await deps.remove(pidFile);
  return targets;
}

export async function closeBrowser(
  client: AgentBrowserClient,
  layout: BrowserLayout,
  partition: string,
  deps: TeardownDeps = systemTeardown,
): Promise<number[]> {
  await client.call("agent_browser_close", {}, AbortSignal.timeout(STOP_CLOSE_MS));
  return killBrowserSession(layout, partition, deps);
}
