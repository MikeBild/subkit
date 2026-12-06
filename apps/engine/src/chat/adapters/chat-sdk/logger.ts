import type { Logger } from "chat";
import { logger } from "../../../logging/index.ts";

function fields(prefix: string, message: string, args: unknown[]) {
  return {
    module: "chat",
    action: `chat_sdk.${prefix}`,
    msg: message,
    ...(args.length > 0
      ? { detail: args.map((arg) => (arg instanceof Error ? arg.message : arg)) }
      : {}),
  };
}

export function chatSdkLogger(prefix = "sdk"): Logger {
  return {
    child: (name: string) => chatSdkLogger(`${prefix}.${name}`),
    debug: (message: string, ...args: unknown[]) => logger.debug(fields(prefix, message, args)),
    info: (message: string, ...args: unknown[]) => logger.debug(fields(prefix, message, args)),
    warn: (message: string, ...args: unknown[]) => logger.warn(fields(prefix, message, args)),
    error: (message: string, ...args: unknown[]) => logger.error(fields(prefix, message, args)),
  };
}
