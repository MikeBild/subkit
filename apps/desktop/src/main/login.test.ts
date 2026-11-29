import { describe, expect, mock, test } from "bun:test";
import type { Session } from "electron";
import type { LoginPhase } from "../shared/ipc.ts";
import { DEFAULT_LOGIN_PATHS, type ServiceDescriptor } from "../shared/server-contract.ts";

const opened: string[] = [];

mock.module("electron", () => ({
  shell: {
    openExternal: async (url: string) => {
      opened.push(url);
    },
  },
  net: { fetch: async () => new Response(null, { status: 500 }) },
}));

const { LoginController } = await import("./login.ts");

const ORIGIN = "https://subkit.example.com";
const INSTALLATION = "0b5c7a1e-2f3d-4c5b-8a9e-1f2a3b4c5d6e";

const descriptor: ServiceDescriptor = {
  version: "13.4.0",
  desktop: {
    minVersion: null,
    login: DEFAULT_LOGIN_PATHS,
    loginSupported: true,
    callbacks: ["subkit://callback"],
    feedbackPath: null,
    anonymousFeedbackPath: null,
  },
};

const exchangingSession = {
  fetch: async () =>
    Response.json({
      installation_id: INSTALLATION,
      cockpit_path: `/cockpit/i/${INSTALLATION}`,
    }),
} as unknown as Session;

function controller(patch: { deviceId?: () => string; onSignedIn?: () => void } = {}) {
  const phases: LoginPhase[] = [];
  const errors: string[] = [];
  const login = new LoginController({
    sessionFor: () => exchangingSession,
    deviceId: patch.deviceId ?? (() => "device-1"),
    deviceLabel: () => "MacBook-Anna",
    callback: () => "subkit://callback",
    appVersion: () => "13.4.0",
    onPhase: (phase) => phases.push(phase),
    onSignedIn: patch.onSignedIn ?? (() => {}),
    onError: (scope) => errors.push(scope),
  });
  return { login, phases, errors };
}

function stateOf(url: string | undefined): string {
  return new URL(url ?? "").searchParams.get("state") ?? "";
}

describe("desktop sign-in controller", () => {
  test("a sign-in that cannot start shows the failed notice and logs the cause", async () => {
    const { login, phases, errors } = controller({
      deviceId: () => {
        throw new Error("device store unreadable");
      },
    });
    await login.start(ORIGIN, descriptor);
    expect(phases).toEqual([{ phase: "failed", origin: ORIGIN, reason: "interrupted" }]);
    expect(errors).toEqual(["login.start"]);
    login.cancel();
    expect(phases).toHaveLength(1);
  });

  test("a sign-in that cannot be stored after the exchange shows the failed notice", async () => {
    const { login, phases, errors } = controller({
      onSignedIn: () => {
        throw new Error("profile store unwritable");
      },
    });
    await login.start(ORIGIN, descriptor);
    const state = stateOf(opened.at(-1));
    expect(await login.handle({ kind: "callback", code: "code-1", state })).toBe(true);
    expect(phases).toEqual([
      { phase: "waiting", origin: ORIGIN },
      { phase: "exchanging", origin: ORIGIN },
      { phase: "idle" },
      { phase: "failed", origin: ORIGIN, reason: "interrupted" },
    ]);
    expect(errors).toEqual(["login.signed-in"]);
  });

  test("a finished sign-in ends idle without an error", async () => {
    const { login, phases, errors } = controller();
    await login.start(ORIGIN, descriptor);
    const state = stateOf(opened.at(-1));
    await login.handle({ kind: "callback", code: "code-2", state });
    expect(phases.at(-1)).toEqual({ phase: "idle" });
    expect(errors).toEqual([]);
  });
});
