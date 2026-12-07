import { ElicitResultSchema as McpElicitResultSchema } from "@modelcontextprotocol/core/internal";
import type { Server } from "@modelcontextprotocol/server";
import { logger } from "../../logging/index.ts";
import {
  ELICITATION_FORM_TIMEOUT_MS,
  type NativeElicitationTransport,
  trackNativeUrlElicitation,
} from "../capabilities/conversation-native-elicitation.ts";
import { isMethodNotSupportedByProtocolVersion } from "./protocol-errors.ts";

type ElicitFormParams = Parameters<NonNullable<NativeElicitationTransport["elicitForm"]>>[0];
type ElicitUrlParams = Parameters<NonNullable<NativeElicitationTransport["elicitUrl"]>>[0];

const PER_REQUEST_ENVELOPE_PROTOCOL = "2026-07-28";

const nativeElicitationUnsupported = new WeakSet<Server>();

export function nativeElicitationSupport(
  server: Server,
  protocol: string | undefined,
): { form: boolean; url: boolean } {
  const none = { form: false, url: false };
  if (protocol === PER_REQUEST_ENVELOPE_PROTOCOL) return none;
  if (server.getNegotiatedProtocolVersion() === PER_REQUEST_ENVELOPE_PROTOCOL) return none;
  if (nativeElicitationUnsupported.has(server)) return none;
  const capabilities = server.getClientCapabilities()?.elicitation;
  if (capabilities === undefined) return none;
  return {
    form: capabilities.form !== undefined || capabilities.url === undefined,
    url: capabilities.url !== undefined,
  };
}

async function sendNativeElicitation<T>(server: Server, send: () => Promise<T>): Promise<T> {
  try {
    return await send();
  } catch (err) {
    if (isMethodNotSupportedByProtocolVersion(err) && !nativeElicitationUnsupported.has(server)) {
      nativeElicitationUnsupported.add(server);
      logger.info({
        module: "mcp",
        action: "mcp.elicitation.native_unsupported",
        msg: "the negotiated protocol version has no elicitation/create; this session answers prompts through polling from now on",
        error: err instanceof Error ? err.message : String(err),
      });
    }
    throw err;
  }
}

export function nativeElicitationTransport(
  server: Server,
  protocol: string | undefined,
  relatedTaskId?: string,
): NativeElicitationTransport | undefined {
  const support = nativeElicitationSupport(server, protocol);
  if (!support.form && !support.url) return undefined;
  return {
    ...(support.form
      ? {
          elicitForm: async (params: ElicitFormParams) =>
            await sendNativeElicitation(
              server,
              async () =>
                await server.request(
                  { method: "elicitation/create", params: { mode: "form", ...params } },
                  McpElicitResultSchema,
                  { timeout: ELICITATION_FORM_TIMEOUT_MS },
                ),
            ),
        }
      : {}),
    ...(support.url
      ? {
          elicitUrl: async (params: ElicitUrlParams) => {
            const unregister = trackNativeUrlElicitation(
              params.elicitationId,
              server.createElicitationCompletionNotifier(params.elicitationId),
            );
            try {
              const result = await sendNativeElicitation(
                server,
                async () =>
                  await server.request(
                    {
                      method: "elicitation/create",
                      params: relatedTaskId
                        ? {
                            ...params,
                            _meta: {
                              "io.modelcontextprotocol/related-task": { taskId: relatedTaskId },
                            },
                          }
                        : params,
                    },
                    McpElicitResultSchema,
                    { timeout: ELICITATION_FORM_TIMEOUT_MS },
                  ),
              );
              if (result.action !== "accept") unregister();
              return result;
            } catch (err) {
              unregister();
              throw err;
            }
          },
        }
      : {}),
  };
}
