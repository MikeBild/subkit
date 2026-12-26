import { createSseParser } from "@shared/sse.ts";
import { ApiError, apiRequest, sessionHeaders } from "@/api/client";
import { cockpitApiHref } from "@/app/installation-context";
import type { JoinedTakeover, TakeoverStreamFrame, WebTakeoverPort } from "../model/web-takeover";

const pathOf = (conversationId: string, rest = "") =>
  `/v1/conversations/${encodeURIComponent(conversationId)}/takeover${rest}`;

async function* framesOf(response: Response): AsyncGenerator<TakeoverStreamFrame> {
  if (!response.ok || !response.body) throw new Error("takeover stream refused");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parse = createSseParser();
  try {
    while (true) {
      const { done, value } = await reader.read();
      for (const frame of parse(decoder.decode(value, { stream: !done })))
        yield { event: frame.event, data: frame.data };
      if (done) return;
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

export function webTakeoverPort(conversationId: string): WebTakeoverPort {
  return {
    async join(publicKey) {
      try {
        return await apiRequest<JoinedTakeover>(pathOf(conversationId), {
          method: "POST",
          headers: { "x-subkit-client": "cockpit" },
          body: JSON.stringify({ public_key: publicKey }),
        });
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return "not_yet";
        if (error instanceof ApiError && [403, 409].includes(error.status)) return null;
        throw error;
      }
    },
    async *watch(viewerId, signal) {
      const path = pathOf(conversationId, `/${encodeURIComponent(viewerId)}/stream`);
      const response = await fetch(cockpitApiHref(path), {
        credentials: "same-origin",
        headers: sessionHeaders({ accept: "text/event-stream" }),
        signal,
      });
      yield* framesOf(response);
    },
    async send(viewerId, sealed) {
      const path = pathOf(conversationId, `/${encodeURIComponent(viewerId)}/input`);
      const response = await fetch(cockpitApiHref(path), {
        method: "POST",
        credentials: "same-origin",
        headers: sessionHeaders({ "content-type": "application/octet-stream" }),
        body: sealed.slice(),
      });
      if (!response.ok) throw new Error("takeover input refused");
    },
  };
}

export async function openTakeoverPage(conversationId: string): Promise<void> {
  await apiRequest(pathOf(conversationId, "/open"), {
    method: "POST",
    headers: { "x-subkit-client": "cockpit" },
  });
}

export async function closeTakeoverPage(conversationId: string): Promise<void> {
  await apiRequest(pathOf(conversationId, "/close"), {
    method: "POST",
    headers: { "x-subkit-client": "cockpit" },
    keepalive: true,
  });
}
