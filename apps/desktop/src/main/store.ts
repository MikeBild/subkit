import { randomUUID } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname } from "node:path";
import { emptyStore, parseStore, type StoreData } from "../shared/profiles.ts";
import { appLog } from "./app-log.ts";

export type JsonFileStatus = "missing" | "ok" | "corrupt" | "unreadable";

export class UnreadableFileError extends Error {
  override readonly name = "UnreadableFileError";

  constructor(path: string, code: string) {
    super(`local_file_unreadable: ${basename(path)} (${code})`);
  }
}

function errorCode(error: unknown): string {
  return String((error as { code?: unknown } | null)?.code ?? "unknown");
}

export function fileExists(path: string): boolean {
  try {
    statSync(path);
    return true;
  } catch (error) {
    if (errorCode(error) === "ENOENT") return false;
    throw error;
  }
}

function writeDurable(path: string, data: string | Uint8Array, flag: "w" | "wx"): void {
  const file = openSync(path, flag, 0o600);
  try {
    try {
      writeFileSync(file, data);
      fsyncSync(file);
    } finally {
      closeSync(file);
    }
  } catch (error) {
    rmSync(path, { force: true });
    throw error;
  }
}

function writeJsonAtomic(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeDurable(temporary, `${JSON.stringify(value, null, 2)}\n`, "w");
  try {
    renameSync(temporary, path);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

export const isJsonObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export class JsonFile {
  private lastStatus: JsonFileStatus = "missing";
  private refusal: UnreadableFileError | null = null;
  private copyDue = false;

  constructor(
    readonly path: string,
    private readonly valid: (value: unknown) => boolean,
  ) {}

  get status(): JsonFileStatus {
    return this.lastStatus;
  }

  get unreadable(): UnreadableFileError | null {
    return this.refusal;
  }

  read(): unknown {
    let text: string;
    try {
      text = readFileSync(this.path, "utf8");
    } catch (error) {
      const code = errorCode(error);
      this.settle(code === "ENOENT" ? "missing" : "unreadable", code);
      return null;
    }
    let value: unknown = null;
    try {
      value = JSON.parse(text);
    } catch {}
    this.settle(this.valid(value) ? "ok" : "corrupt");
    return value;
  }

  write(value: unknown): void {
    if (this.refusal) throw this.refusal;
    if (this.copyDue) this.keepCopy();
    writeJsonAtomic(this.path, value);
  }

  keepCopy(): void {
    if (fileExists(this.path)) {
      const stamp = new Date().toISOString().replaceAll(":", "-");
      const copy = `${this.path}.kept-${stamp}-${randomUUID().slice(0, 8)}`;
      writeDurable(copy, readFileSync(this.path), "wx");
    }
    this.copyDue = false;
  }

  private settle(status: JsonFileStatus, code = ""): void {
    const changed = status !== this.lastStatus;
    this.lastStatus = status;
    this.refusal = status === "unreadable" ? new UnreadableFileError(this.path, code) : null;
    this.copyDue = status === "corrupt";
    if (!changed) return;
    const file = basename(this.path);
    if (this.refusal) appLog.error("store.unreadable", this.refusal, { file });
    else if (status === "corrupt") appLog.warn("store.corrupt", { file });
  }
}

const SAVE_DELAY_MS = 750;

export class ProfileStore {
  private current: StoreData = emptyStore();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly file: JsonFile;

  constructor(
    path: string,
    private readonly onError: (error: unknown) => void,
    private readonly onChange: (data: StoreData) => void = () => {},
  ) {
    this.file = new JsonFile(path, (value) => isJsonObject(value) && Array.isArray(value.profiles));
  }

  load(): void {
    this.current = parseStore(this.file.read());
  }

  get data(): StoreData {
    return this.current;
  }

  update(change: (data: StoreData) => StoreData, urgent = true): void {
    this.current = change(this.current);
    if (this.file.status === "ok" || this.file.status === "missing") this.onChange(this.current);
    if (urgent) {
      this.flush();
      return;
    }
    this.timer ??= setTimeout(() => this.flush(), SAVE_DELAY_MS);
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    try {
      this.file.write(this.current);
    } catch (error) {
      this.onError(error);
    }
  }
}
