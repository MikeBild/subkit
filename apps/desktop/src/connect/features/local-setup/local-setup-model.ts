import { OLLAMA_PRESET } from "@shared/llm-providers.ts";
import { type DiscoveredModelServer, loopbackModelOrigin } from "@shared/local-model-server.ts";
import type { MessageKey } from "../../../shared/i18n.ts";
import type { LocalFinishInput } from "../../../shared/ipc.ts";
import {
  type AiProvider,
  LOCAL_SETUP_STEPS,
  type LocalErrorKind,
  type LocalSetupStep,
  ownerName,
  type SetupPhase,
} from "../../../shared/local/local-workspace-model.ts";
import type { LocalSetupModel } from "../../domain/index.ts";

export type AiKind = "provider" | "model";

export interface SetupForm {
  name: string;
  aiKind: AiKind;
  provider: AiProvider;
  key: string;
  origin: string;
  originEdited: boolean;
  model?: string | undefined;
  aiError: boolean;
}

export const DEFAULT_MODEL_SERVER = OLLAMA_PRESET.defaultBaseUrl;

export const INITIAL_FORM: SetupForm = {
  name: "",
  aiKind: "provider",
  provider: "anthropic",
  key: "",
  origin: DEFAULT_MODEL_SERVER,
  originEdited: false,
  aiError: false,
};

export type FormChange =
  | { field: "name"; value: string }
  | { field: "aiKind"; value: AiKind }
  | { field: "provider"; value: AiProvider }
  | { field: "key"; value: string }
  | { field: "origin"; value: string }
  | { field: "model"; origin: string; value: string }
  | { field: "aiError"; value: boolean };

export function editForm(form: SetupForm, change: FormChange): SetupForm {
  switch (change.field) {
    case "name":
      return { ...form, name: change.value };
    case "aiKind":
      return change.value === form.aiKind
        ? form
        : { ...form, aiKind: change.value, key: "", aiError: false };
    case "provider":
      return { ...form, provider: change.value, aiError: false };
    case "key":
      return { ...form, key: change.value, aiError: false };
    case "origin":
      return {
        ...form,
        origin: change.value,
        originEdited: true,
        model: undefined,
        aiError: false,
      };
    case "model":
      return {
        ...form,
        origin: change.origin,
        originEdited: true,
        model: change.value,
        aiError: false,
      };
    case "aiError":
      return { ...form, aiError: change.value };
  }
}

export function withDiscoveredModels(form: SetupForm, servers: DiscoveredModelServer[]): SetupForm {
  const first = servers[0];
  if (form.aiKind !== "model" || !first) return form;
  const suggestion = servers.length === 1 ? first.origin : "";
  const origin = form.originEdited ? form.origin : suggestion;
  const available = servers.find((server) => server.origin === loopbackModelOrigin(origin))?.models;
  const model = form.model ?? (available && (available.length === 1 ? available[0] : ""));
  return { ...form, origin, model };
}

export function stepName(step: number): LocalSetupStep {
  return LOCAL_SETUP_STEPS[step] ?? "setting";
}

export function finishInput(form: SetupForm): LocalFinishInput | null {
  const name = ownerName(form.name);
  if (!name) return null;
  if (form.aiKind === "provider") {
    const key = form.key.trim();
    return key ? { name, ai: { kind: "provider", provider: form.provider, key } } : null;
  }
  const origin = loopbackModelOrigin(form.origin);
  if (!origin || form.model === "") return null;
  return { name, ai: { kind: "model", origin, ...(form.model ? { model: form.model } : {}) } };
}

export function skipInput(form: SetupForm): LocalFinishInput | null {
  const name = ownerName(form.name);
  return name ? { name, ai: null } : null;
}

export function canContinue(screen: LocalSetupModel, form: SetupForm): boolean {
  switch (screen.step) {
    case 0:
      return screen.folderRefusal === null && !screen.working;
    case 1:
      return ownerName(form.name) !== null;
    default:
      return screen.done && screen.error === null;
  }
}

export function aiFieldError(form: SetupForm, error: LocalErrorKind | null): MessageKey | null {
  if (form.aiKind === "provider" && error === "keyRejected") return "workspace.keyError";
  if (form.aiKind === "model" && error === "modelUnavailable") return "workspace.modelError";
  if (form.aiKind === "provider" && error === "providerUnavailable")
    return "workspace.providerError";
  if (!form.aiError) return null;
  return form.aiKind === "provider" ? "workspace.keyError" : "workspace.originError";
}

export type SetupRemedy = "retry" | "port" | "folder";

export interface ErrorCopy {
  title: MessageKey;
  body: MessageKey | null;
  remedy: SetupRemedy;
}

export function errorCopy(kind: LocalErrorKind, phase?: SetupPhase): ErrorCopy {
  switch (kind) {
    case "port":
      return { title: "workspace.err.port.title", body: "workspace.err.port.body", remedy: "port" };
    case "disk":
      return {
        title: "workspace.err.disk.title",
        body: "workspace.err.disk.body",
        remedy: "retry",
      };
    case "permission":
      return {
        title: "workspace.err.permission.title",
        body: "workspace.err.permission.body",
        remedy: "folder",
      };
    case "folder":
      return {
        title: "workspace.err.folder.title",
        body: "workspace.folderError",
        remedy: "folder",
      };
    case "keychain":
      return {
        title: "workspace.err.keychain.title",
        body: "workspace.err.keychain.body",
        remedy: "retry",
      };
    case "secrets":
      return {
        title: "workspace.err.secrets.title",
        body: "workspace.err.secrets.body",
        remedy: "retry",
      };
    case "unreadable":
      return {
        title: "workspace.err.unreadable.title",
        body: "workspace.err.unreadable.body",
        remedy: "retry",
      };
    case "modelUnavailable":
      return { title: "workspace.model", body: "workspace.modelError", remedy: "retry" };
    case "providerUnavailable":
      return { title: "workspace.provider", body: "workspace.providerError", remedy: "retry" };
    case "keyRejected":
      return {
        title: "workspace.err.keyRejected.title",
        body: "workspace.keyError",
        remedy: "retry",
      };
    case "restore":
      return {
        title: "workspace.err.restore.title",
        body: "workspace.err.restore.body",
        remedy: "retry",
      };
    case "move":
      return {
        title: "workspace.err.move.title",
        body: "workspace.err.move.body",
        remedy: "retry",
      };
    case "database":
      return {
        title: "workspace.err.database.title",
        body: "workspace.err.database.body",
        remedy: "retry",
      };
    case "version":
      return {
        title: "workspace.err.version.title",
        body: "workspace.err.version.body",
        remedy: "retry",
      };
    case "failed":
      if (phase === "engine")
        return { title: "startup.engine.title", body: "startup.engine.next", remedy: "retry" };
      if (phase === "workspace")
        return { title: "workspace.err.setup.title", body: null, remedy: "retry" };
      return {
        title: "workspace.err.failed.title",
        body: "workspace.err.failed.body",
        remedy: "retry",
      };
  }
}

export const ERROR_CODES: Record<LocalErrorKind, string> = {
  port: "local_port_busy",
  disk: "local_disk_full",
  permission: "local_permission_denied",
  folder: "local_folder_refused",
  keychain: "local_keychain_locked",
  secrets: "local_secrets_missing",
  unreadable: "local_file_unreadable",
  keyRejected: "llm_key_rejected",
  modelUnavailable: "llm_model_unavailable",
  providerUnavailable: "llm_provider_unavailable",
  database: "local_database_failed",
  version: "local_version_newer",
  failed: "local_start_failed",
  restore: "local_restore_failed",
  move: "local_move_failed",
};

export const PHASE_LABEL: Record<SetupPhase, MessageKey> = {
  database: "workspace.phase.database",
  engine: "workspace.phase.engine",
  workspace: "workspace.phase.workspace",
};

export const STEP_LABEL: Record<LocalSetupStep, MessageKey> = {
  folder: "workspace.step.folder",
  you: "workspace.step.you",
  setting: "workspace.step.setting",
};
