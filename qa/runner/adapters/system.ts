import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { lstat, readdir, readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";

export interface ProcessResult {
  readonly exitCode: number | null;
  readonly timedOut: boolean;
}

export interface RunOptions {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  readonly timeoutMs: number;
  readonly logPath?: string;
}

export async function runProcess(
  command: readonly string[],
  options: RunOptions,
): Promise<ProcessResult> {
  const log = options.logPath
    ? createWriteStream(options.logPath, { flags: "a", mode: 0o600 })
    : null;
  const child = Bun.spawn([...command], {
    cwd: options.cwd,
    env: options.env,
    stdin: "ignore",
    stdout: log ? "pipe" : "inherit",
    stderr: log ? "pipe" : "inherit",
  });
  const pump = async (stream: ReadableStream<Uint8Array> | null | undefined) => {
    if (!stream || !log) return;
    for await (const chunk of stream) log.write(chunk);
  };
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill("SIGTERM");
    setTimeout(() => child.kill("SIGKILL"), 10_000).unref();
  }, options.timeoutMs);
  await Promise.all([
    pump(child.stdout as ReadableStream<Uint8Array> | undefined),
    pump(child.stderr as ReadableStream<Uint8Array> | undefined),
    child.exited,
  ]);
  clearTimeout(timer);
  await new Promise<void>((resolve) => (log ? log.end(resolve) : resolve()));
  return { exitCode: timedOut ? null : child.exitCode, timedOut };
}

export async function capture(
  command: readonly string[],
  cwd: string,
  env?: Record<string, string>,
): Promise<string> {
  const child = Bun.spawn([...command], {
    cwd,
    env: env ?? (process.env as Record<string, string>),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) {
    const reason = stderr.trim() || stdout.trim() || "no output";
    throw new Error(`${command[0]} ${command[1] ?? ""} exited ${code}: ${reason.slice(-400)}`);
  }
  return stdout;
}

export async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return null;
  }
}

export async function sha256File(path: string): Promise<string> {
  return createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
}

export async function listFiles(root: string): Promise<{ path: string; size: number }[]> {
  const found: { path: string; size: number }[] = [];
  const walk = async (folder: string) => {
    let entries: string[];
    try {
      entries = await readdir(folder);
    } catch {
      return;
    }
    for (const name of entries.sort()) {
      const full = join(folder, name);
      const info = await lstat(full);
      if (info.isSymbolicLink()) continue;
      if (info.isDirectory()) await walk(full);
      else if (info.isFile())
        found.push({ path: relative(root, full), size: (await stat(full)).size });
    }
  };
  await walk(root);
  return found;
}

export const env = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}`);
  return value;
};
