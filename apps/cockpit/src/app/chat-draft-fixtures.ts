import { act } from "react";
import {
  CONVERSATION,
  conversationRecord,
  outcome,
  textMessage,
} from "./conversation-journey-fixtures";
import { type Journey, json, type LiveStream, liveStream, mount } from "./journey-fixtures";
import { BASE_PERMISSIONS, NOW, USER } from "./workspace-journey-fixtures";

export const FIRST = CONVERSATION;
export const SECOND = "77777777-7777-4777-8777-777777777777";
export const CREATED = "88888888-8888-4888-8888-888888888888";

const TITLES: Record<string, string> = {
  [FIRST]: "Invoices",
  [SECOND]: "Weekly report",
  [CREATED]: "Fresh chat",
};

export const chatRecord = (id: string) => ({ ...conversationRecord(TITLES[id] ?? ""), id });

export function finishTurn(turn: LiveStream | undefined, id: string) {
  if (!turn) throw new Error("the message was never sent");
  turn.push(...outcome(chatRecord(id)));
  turn.close();
}

export interface SentRequest {
  path: string;
  body: string;
  answer: (response: Response) => void;
  stream: () => LiveStream;
}

export const refused = () =>
  json({ error: { code: "provider_unavailable", message: "The provider did not answer." } }, 503);

export async function mountDrafts(path: string, stagedFiles: string[] = []) {
  const sent: SentRequest[] = [];
  const listed = [FIRST, SECOND];
  const stored: { id: string; text: string }[] = [];
  const detail = (id: string) => ({
    conversation: chatRecord(id),
    owner: { id: USER, kind: "user", name: "Mira" },
    created_resources: [],
    messages: [
      ...(id === CREATED ? [] : [textMessage(`m-${id}`, "user", `Question of ${TITLES[id]}`)]),
      ...stored
        .filter((message) => message.id === id)
        .map((message, index) => textMessage(`m-${id}-${index}`, "user", message.text)),
    ],
    tool_calls: [],
  });
  const record = (url: URL, init?: RequestInit) =>
    new Promise<Response>((answer) => {
      sent.push({
        path: url.pathname.replace(/^.*\/v1\//, "/v1/"),
        body: String(init?.body ?? ""),
        answer,
        stream: () => {
          const turn = liveStream();
          answer(turn.response());
          return turn;
        },
      });
    });
  const app = await mount(path, {
    locale: "en",
    permissions: [...BASE_PERMISSIONS, "conversation:read", "conversation:write"],
    routes: {
      "POST /v1/conversations(/.*)?": record,
      "/v1/chat/composer/attachments": () => ({
        items: stagedFiles.map((name) => ({
          id: `tray-${name}`,
          file: {
            id: `fid-${name}`,
            filename: name,
            content_type: "text/plain",
            size_bytes: 4,
            status: "ready",
            slug: name,
          },
          staged_at: NOW,
          expires_at: "2099-01-01T00:00:00.000Z",
        })),
      }),
      "POST /v1/chat/composer/attachments/claim": () => refused(),
      "/v1/conversations": () => ({ items: listed.map(chatRecord), next_cursor: null }),
      ...Object.fromEntries(
        [FIRST, SECOND, CREATED].flatMap((id) => [
          [`/v1/conversations/${id}`, () => detail(id)],
          [
            `/v1/conversations/${id}/tool-policies`,
            () => ({ policies: {}, eligible_no_confirm_tools: [] }),
          ],
        ]),
      ),
    },
  });
  Object.defineProperty(globalThis, "FileReader", {
    configurable: true,
    value: app.dom.window.FileReader,
  });
  const draft = () => (app.find("chat-composer-input") as HTMLTextAreaElement | null)?.value;
  const open = async (id: string) => {
    if (!app.find("chat-list-panel")) await app.click("conversation-list-trigger");
    await app.click(`conversation-item-${listed.indexOf(id)}`);
  };
  const startNew = () =>
    app.click(app.find("chat-list-panel") ? "conversation-new" : "chat-bar-new");
  const type = (text: string) => app.fill("chat-composer-input", text);
  const send = () => app.key("chat-composer-input", "Enter");
  const attach = async (name: string) => {
    const input = app.find("chat-attach-input") as HTMLInputElement;
    const file = new app.dom.window.File(["data"], name, { type: "text/plain" });
    await act(async () => {
      Object.defineProperty(input, "files", { configurable: true, value: [file] });
      input.dispatchEvent(new app.dom.window.Event("change", { bubbles: true }));
    });
    await app.settle();
  };
  const files = () => app.find("chat-attachments")?.textContent ?? "";
  const answer = async (request: SentRequest | undefined, response: Response) => {
    if (!request) throw new Error("the request was never sent");
    request.answer(response);
    await app.settle(60);
  };
  const list = (id: string) => listed.push(id);
  const store = (id: string, text: string) => stored.push({ id, text });
  const stage = async (name: string) => {
    stagedFiles.push(name);
    await act(async () => {
      app.dom.window.dispatchEvent(new app.dom.window.Event("focus"));
    });
    await app.settle();
  };
  const queued = () => app.find("chat-queued")?.textContent ?? "";
  return {
    app: app as Journey,
    sent,
    draft,
    open,
    startNew,
    type,
    send,
    attach,
    files,
    answer,
    list,
    store,
    stage,
    queued,
  };
}
