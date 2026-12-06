import { createHmac } from "node:crypto";
import { z } from "zod";

export function telegramWebhookSecret(token: string): string {
  return createHmac("sha256", token).update("subkit:telegram:webhook:v1").digest("hex");
}

const update = z.object({ update_id: z.number().int().nonnegative() }).passthrough();
export type TelegramUpdate = z.infer<typeof update>;

export class TelegramBotApi {
  readonly webhookSecret: string;

  constructor(
    private readonly token: string,
    private readonly transport: (input: string, init: RequestInit) => Promise<Response> = fetch,
  ) {
    if (!/^\d+:[A-Za-z0-9_-]+$/.test(token)) throw new Error("Invalid Telegram bot token");
    this.webhookSecret = telegramWebhookSecret(token);
  }

  private async call<T>(
    method: string,
    body: Record<string, unknown>,
    schema: z.ZodType<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    let response: Response;
    try {
      response = await this.transport(`https://api.telegram.org/bot${this.token}/${method}`, {
        method: "POST",
        redirect: "error",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: signal ?? AbortSignal.timeout(35_000),
      });
    } catch {
      throw new Error(`Telegram ${method} could not reach the Bot API`);
    }
    if (!response.ok) throw new Error(`Telegram ${method} returned HTTP ${response.status}`);
    const result = z
      .object({ ok: z.literal(true), result: schema })
      .safeParse(await response.json());
    if (!result.success) throw new Error(`Unexpected Telegram ${method} response`);
    return result.data.result;
  }

  getMe() {
    return this.call(
      "getMe",
      {},
      z.object({
        id: z.number().int().positive(),
        username: z.string().regex(/^[A-Za-z0-9_]{1,32}$/),
      }),
    );
  }

  getUpdates(offset: number | undefined, signal: AbortSignal) {
    return this.call(
      "getUpdates",
      { offset, timeout: 25, allowed_updates: ["message", "callback_query"] },
      z.array(update),
      AbortSignal.any([signal, AbortSignal.timeout(35_000)]),
    );
  }

  setWebhook(url: string) {
    return this.call(
      "setWebhook",
      { url, secret_token: this.webhookSecret, allowed_updates: ["message", "callback_query"] },
      z.literal(true),
    );
  }

  deleteWebhook() {
    return this.call("deleteWebhook", {}, z.literal(true));
  }
}
