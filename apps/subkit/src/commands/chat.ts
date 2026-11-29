import * as prompts from "@clack/prompts";
import type { components } from "@cli-core/engine-api/openapi.d.ts";
import { emitList, printJson } from "@cli-core/format";
import { defineCommand } from "citty";
import { pickId } from "../lib/pick.ts";
import { makeClient, withCommandErrors } from "./command-runtime.ts";

type Schemas = components["schemas"];
type ChatPlatform = Schemas["InstallChatWorkspace"]["platform"];

const CHAT_PLATFORMS: readonly ChatPlatform[] = ["slack", "teams", "google_chat"];

function chatPlatform(value: string): ChatPlatform {
  const platform = CHAT_PLATFORMS.find((candidate) => candidate === value);
  if (!platform) throw new Error(`platform must be one of: ${CHAT_PLATFORMS.join(", ")}`);
  return platform;
}

const spacesCommand = defineCommand({
  meta: { name: "spaces", description: "List chat spaces installed in this tenant" },
  args: { json: { type: "boolean", description: "JSON output" } },
  async run({ args }) {
    const client = makeClient();
    return withCommandErrors(
      async () => {
        const { items } = await client.listChatWorkspaces();
        if (args.json) {
          printJson(items);
          return;
        }
        emitList(
          false,
          ["id", "platform", "workspace_id", "default_channel", "created_at"],
          items.map((item) => ({ ...item })),
        );
      },
      { json: Boolean(args.json) },
    );
  },
});

const installSpaceCommand = defineCommand({
  meta: {
    name: "install-space",
    description: "Register a chat space with the engine (Google Chat / Slack)",
  },
  args: {
    platform: { type: "positional", required: false, description: "google_chat | slack" },
    workspace_id: {
      type: "positional",
      required: false,
      description: "Native space id, e.g. spaces/<id> (Slack: team id T…)",
    },
    "bot-token": { type: "string", description: "Slack bot token (xoxb-…) — required for slack" },
    "default-channel": { type: "string", description: "Optional default channel" },
    as: {
      type: "string",
      description: "Installer platform user id (auto-filled from a pending space when omitted)",
    },
    json: { type: "boolean", description: "JSON output" },
  },
  async run({ args }) {
    const client = makeClient();
    return withCommandErrors(
      async () => {
        let pending: Schemas["PendingChatSpace"][] = [];
        try {
          pending = (await client.listPendingChatSpaces()).items;
        } catch {
          pending = [];
        }
        const byWorkspace = new Map(pending.map((c) => [c.workspace_id, c]));

        let workspaceId = args.workspace_id;
        if (!workspaceId) {
          if (pending.length === 0) {
            throw new Error(
              "no pending spaces to pick — add the app to a space and message it once, " +
                "or install explicitly: subkit chat install-space <platform> <workspace_id> --as <your-id>",
            );
          }
          workspaceId = await pickId({
            label: "chat space",
            fetch: async () =>
              pending.map((c) => ({
                id: c.workspace_id,
                name: c.display_name ?? c.workspace_id,
                detail: c.platform,
              })),
          });
        }

        const candidate = byWorkspace.get(workspaceId);

        const selected = candidate?.platform ?? args.platform;
        let platform = selected ? chatPlatform(selected) : undefined;
        if (!platform) {
          const picked = await prompts.select({
            message: "Which platform?",
            options: [
              { value: "google_chat", label: "Google Chat" },
              { value: "slack", label: "Slack" },
            ],
          });
          if (prompts.isCancel(picked)) throw new Error("platform is required");
          platform = picked as ChatPlatform;
        }

        const installer = args.as ?? candidate?.installer_platform_user_id;
        if (!installer) {
          throw new Error(
            "installer id required — pass --as <your platform user id>, " +
              "or message the space first so it appears in the picker (auto-fills it)",
          );
        }

        let botToken = args["bot-token"];
        if (platform === "slack" && !botToken) {
          const entered = await prompts.text({
            message: "Slack bot token (xoxb-…)",
            validate: (v) => (v?.startsWith("xoxb-") ? undefined : "expected an xoxb- token"),
          });
          if (prompts.isCancel(entered)) throw new Error("bot_token is required for slack");
          botToken = entered;
        }

        const body: Schemas["InstallChatWorkspace"] = {
          platform,
          workspace_id: workspaceId,
          installer_platform_user_id: installer,
          ...(botToken ? { bot_token: botToken } : {}),
          ...(args["default-channel"] ? { default_channel: args["default-channel"] } : {}),
        };
        const result = await client.installChatWorkspace(body);
        if (args.json) {
          printJson(result);
          return;
        }
        const label = candidate?.display_name ?? result.workspace_id;
        process.stdout.write(
          `installed ${result.platform} space ${label} — chat there now; /new resets it\n`,
        );
      },
      { json: Boolean(args.json) },
    );
  },
});

const removeSpaceCommand = defineCommand({
  meta: { name: "remove-space", description: "Remove a chat-space install" },
  args: {
    id: { type: "positional", required: false, description: "Chat workspace row id" },
    yes: { type: "boolean", description: "Skip confirmation" },
    json: { type: "boolean", description: "JSON output" },
  },
  async run({ args }) {
    const client = makeClient();
    return withCommandErrors(
      async () => {
        const id = await pickId({
          label: "chat workspace id",
          argValue: args.id,
          fetch: async () => {
            const { items } = await client.listChatWorkspaces();
            return items.map((w) => ({ id: w.id, name: w.workspace_id, detail: w.platform }));
          },
        });
        if (!args.yes) {
          const confirmed = await prompts.confirm({ message: `Remove chat space "${id}"?` });
          if (!confirmed || prompts.isCancel(confirmed)) return;
        }
        const result = await client.removeChatWorkspace(id);
        if (args.json) {
          printJson(result);
          return;
        }
        process.stdout.write("removed\n");
      },
      { json: Boolean(args.json) },
    );
  },
});

export const chatCommand = defineCommand({
  meta: { name: "chat", description: "Manage external chat spaces (Google Chat / Slack)" },
  subCommands: {
    spaces: spacesCommand,
    "install-space": installSpaceCommand,
    "remove-space": removeSpaceCommand,
  },
});
