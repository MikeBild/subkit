import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface JourneyFixture {
  readonly base: string;
  readonly adminKey: string;
  readonly browserKey: string;
  readonly personKey: string;
  readonly userId: string;
  readonly connectorId: string;
}

export const runtimeDir = (): string => process.env.QA_RUNTIME ?? ".journeys/chat-first";
export const evidenceDir = (): string => process.env.QA_EVIDENCE ?? join(runtimeDir(), "evidence");
export const fixturePath = (): string => join(runtimeDir(), "chat-first-fixture.json");
export const storagePath = (): string => join(runtimeDir(), "chat-first-session.json");

export const readFixture = (): JourneyFixture =>
  JSON.parse(readFileSync(fixturePath(), "utf8")) as JourneyFixture;

export class EngineError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
    readonly body: unknown,
  ) {
    super(`${path} answered HTTP ${status}: ${JSON.stringify(body).slice(0, 300)}`);
  }
}

export class Engine {
  constructor(
    private readonly base: string,
    private readonly key: string | null,
  ) {}

  async call<T>(
    method: string,
    path: string,
    body?: unknown,
    expected?: number,
    timeoutMs = 30_000,
  ): Promise<T> {
    const response = await fetch(this.base + path, {
      method,
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        ...(this.key ? { authorization: `Bearer ${this.key}` } : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const value = (await response.json().catch(() => null)) as T;
    const ok = expected === undefined ? response.ok : response.status === expected;
    if (!ok) throw new EngineError(response.status, path, value);
    return value;
  }

  get<T>(path: string): Promise<T> {
    return this.call<T>("GET", path);
  }

  post<T>(path: string, body: unknown, expected?: number): Promise<T> {
    return this.call<T>("POST", path, body, expected);
  }

  put<T>(path: string, body: unknown): Promise<T> {
    return this.call<T>("PUT", path, body);
  }

  delete(path: string): Promise<unknown> {
    return this.call("DELETE", path);
  }
}

export const adminEngine = (fixture: JourneyFixture = readFixture()): Engine =>
  new Engine(fixture.base, fixture.adminKey);
