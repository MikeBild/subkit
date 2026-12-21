import type { NotificationPauseBody } from "@shared/notification-pause.ts";
import {
  freshHeld,
  type Held,
  heldHint,
  PAUSE_PATH,
  type PauseSupport,
  parsePause,
  pauseSupportOf,
  pauseToggle,
  trayMute,
} from "../shared/pause-model.ts";
import {
  desktopQuietHours,
  type PersonalSchedule,
  personalSchedule,
  scheduleWithQuietHours,
} from "../shared/personal-schedule.ts";
import { DEFAULT_QUIET_HOURS, type QuietHours } from "../shared/quiet-hours.ts";
import type { WorkspaceApi } from "./workspace-api.ts";

export const PAUSE_MS = 60 * 60_000;

export interface PauseHost {
  settings(): { quietHours: QuietHours; pauseUntil: number | null };
  setLocalPause(until: number | null): void;
  api(): Pick<WorkspaceApi, "send"> | null;
  render(): void;
  onError(scope: string, error: unknown): void;
}

export class PauseFlow {
  private support: PauseSupport = "unknown";
  private scheduleSupport: PauseSupport = "unknown";
  private server: NotificationPauseBody | null = null;
  private held: Held | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  private schedule: PersonalSchedule | null = null;
  private generation = 0;
  private updates: Promise<void> = Promise.resolve();

  constructor(private readonly host: PauseHost) {}

  reset(): void {
    this.generation++;
    this.updates = Promise.resolve();
    this.schedule = null;
    this.server = null;
    this.held = null;
    this.support = "unknown";
    this.scheduleSupport = "unknown";
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  quietHours(): QuietHours {
    if (this.schedule) return desktopQuietHours(this.schedule);
    return this.host.api() && this.scheduleSupport !== "local"
      ? DEFAULT_QUIET_HOURS
      : this.host.settings().quietHours;
  }

  changeHours(hours: QuietHours): boolean {
    const api = this.host.api();
    if (!api || this.scheduleSupport === "local") return false;
    const generation = this.generation;
    this.updates = this.updates
      .then(async () => {
        if (generation !== this.generation) return;
        const current =
          this.schedule ?? personalSchedule((await api.send("GET", "/v1/identity/me/setup")).json);
        if (!current) throw new Error("notification schedule unavailable");
        if (generation !== this.generation) return;
        const notifications = scheduleWithQuietHours(current, hours);
        const result = await api.send(
          "PUT",
          "/v1/identity/me/setup",
          JSON.stringify({ notifications }),
        );
        if (result.status !== 200) throw new Error(`notification schedule ${result.status}`);
        if (generation === this.generation) {
          const saved = personalSchedule(result.json);
          if (!saved) throw new Error("Invalid notification schedule response");
          this.schedule = saved;
          this.scheduleSupport = "server";
          this.host.render();
        }
      })
      .catch((error) => this.host.onError("schedule.write", error));
    return true;
  }

  async loadHours(): Promise<void> {
    const api = this.host.api();
    if (!api) return;
    const generation = this.generation;
    const updates = this.updates;
    await updates;
    if (generation !== this.generation) return;
    try {
      const result = await api.send("GET", "/v1/identity/me/setup");
      if (generation !== this.generation || updates !== this.updates) return;
      if (result.status === 404 || result.status === 405) {
        this.scheduleSupport = "local";
        this.schedule = null;
      } else {
        if (result.status !== 200) throw new Error(`notification schedule ${result.status}`);
        const schedule = personalSchedule(result.json);
        if (!schedule) throw new Error("Invalid notification schedule response");
        this.schedule = schedule;
        this.scheduleSupport = "server";
      }
      this.host.render();
    } catch (error) {
      this.host.onError("schedule.read", error);
    }
  }

  mute() {
    const settings = this.host.settings();
    return trayMute({
      support: this.support,
      scheduleSupport: this.scheduleSupport,
      server: this.server,
      held: this.held,
      quietHours: settings.quietHours,
      localPauseUntil: settings.pauseUntil,
      now: Date.now(),
    });
  }

  muted(): boolean {
    return this.mute() !== null;
  }

  paused(): boolean {
    return this.mute()?.reason === "paused" || freshHeld(this.held, Date.now())?.by === "pause";
  }

  async load(): Promise<void> {
    const api = this.host.api();
    if (!api) return;
    try {
      const generation = this.generation;
      const { status, json } = await api.send("GET", PAUSE_PATH);
      if (generation !== this.generation) return;
      this.support = pauseSupportOf(status) ?? this.support;
      if (this.support === "server") this.server = parsePause(json) ?? this.server;
    } catch (error) {
      this.host.onError("pause.read", error);
    }
    this.scheduleEnd();
    this.host.render();
  }

  onStreamEvent(name: string, data: string): void {
    const held = heldHint(data, Date.now());
    if (!held && name !== "hello" && name !== "ping" && !data.includes('"delivery"')) return;
    const changed = held?.by !== this.held?.by || held?.until !== this.held?.until;
    this.held = held;
    if (changed) void this.load();
  }

  async toggle(): Promise<void> {
    const paused = this.mute()?.reason === "paused";
    const api = this.host.api();
    if (this.support === "server" && api) {
      const generation = this.generation;
      const request = pauseToggle(paused);
      try {
        const { status, json } =
          request.method === "PUT"
            ? await api.send("PUT", PAUSE_PATH, JSON.stringify(request.body))
            : await api.send("DELETE", PAUSE_PATH);
        if (generation !== this.generation) return;
        if (status >= 200 && status < 300) this.server = parsePause(json) ?? this.server;
        else this.host.onError("pause.write", new Error(`pause ${status}`));
      } catch (error) {
        this.host.onError("pause.write", error);
      }
      this.scheduleEnd();
      this.host.render();
      return;
    }
    this.host.setLocalPause(paused ? null : Date.now() + PAUSE_MS);
    this.scheduleEnd();
    this.host.render();
  }

  scheduleEnd(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const until = this.mute()?.until?.getTime() ?? null;
    if (until === null || until <= Date.now() || until - Date.now() > 2 ** 31 - 1) return;
    this.timer = setTimeout(
      () => {
        this.scheduleEnd();
        this.host.render();
      },
      until - Date.now() + 500,
    );
  }
}
