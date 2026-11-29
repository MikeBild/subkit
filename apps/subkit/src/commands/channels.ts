import { printJson } from "@cli-core/format";
import { defineCommand } from "citty";
import { makeClient, withCommandErrors } from "./command-runtime.ts";

const telegramConnect = defineCommand({
  meta: { name: "connect", description: "Connect a Telegram bot" },
  args: { "bot-token": { type: "string", required: true, description: "Telegram bot token" } },
  async run({ args }) {
    const client = makeClient();
    return withCommandErrors(async () => {
      printJson(
        await client.request("POST", "/v1/channels/telegram/connect", {
          bot_token: args["bot-token"],
        }),
      );
    });
  },
});

const telegramStatus = defineCommand({
  meta: { name: "status", description: "Show connected Telegram bots" },
  async run() {
    const client = makeClient();
    return withCommandErrors(async () =>
      printJson(await client.request("GET", "/v1/channels/telegram/status")),
    );
  },
});

const telegramPair = defineCommand({
  meta: { name: "pair", description: "Create a one-time Telegram pairing link" },
  args: { "bot-id": { type: "string", required: true, description: "Telegram bot id" } },
  async run({ args }) {
    const client = makeClient();
    return withCommandErrors(async () =>
      printJson(
        await client.request(
          "POST",
          `/v1/channels/telegram/${encodeURIComponent(args["bot-id"])}/pair`,
        ),
      ),
    );
  },
});

const telegramDisconnect = defineCommand({
  meta: { name: "disconnect", description: "Revoke a Telegram bot connection" },
  args: { "bot-id": { type: "string", required: true, description: "Telegram bot id" } },
  async run({ args }) {
    const client = makeClient();
    return withCommandErrors(async () => {
      await client.request("DELETE", `/v1/channels/telegram/${encodeURIComponent(args["bot-id"])}`);
      process.stdout.write("disconnected\n");
    });
  },
});

export const channelsCommand = defineCommand({
  meta: { name: "channels", description: "Manage personal communication channels" },
  subCommands: {
    telegram: defineCommand({
      meta: { name: "telegram", description: "Connect, pair or revoke Telegram" },
      subCommands: {
        connect: telegramConnect,
        status: telegramStatus,
        pair: telegramPair,
        disconnect: telegramDisconnect,
      },
    }),
  },
});
