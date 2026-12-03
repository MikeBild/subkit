"""Local Slack callback receiver, deterministic model, and Cockpit TCP relay."""
import asyncio
import base64
import json
import os
import ssl
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs

TOKEN = os.environ["QA_SLACK_BOT"]
MODEL_KEY = os.environ["QA_MODEL_KEY"]
CHECKPOINT = "Confirm the synthetic handoff checkpoint?"
ANCHOR = "ORCHID HANDOFF 617"
ledger = []
messages = []
rejected_channels = set()
pushes = []
lock = threading.Lock()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, value, status=200):
        data = json.dumps(value).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.headers.get("Authorization") != f"Bearer {MODEL_KEY}":
            return self.reply({}, 404)
        with lock:
            if self.path == "/state":
                return self.reply({"requests": ledger, "messages": messages})
            if self.path == "/push-state":
                return self.reply({"pushes": pushes})
        return self.reply({}, 404)

    def do_POST(self):
        raw = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        if self.server.server_port == 443 and self.path in {"/fcm/send/qa-control", "/fcm/send/qa-daily"}:
            receipt = {
                "path": self.path,
                "encoding": self.headers.get("Content-Encoding"),
                "ciphertext": base64.b64encode(raw).decode(),
            }
            with lock:
                pushes.append(receipt)
            return self.reply({}, 201)
        content_type = self.headers.get("Content-Type", "")
        if "json" in content_type:
            body = json.loads(raw)
        else:
            body = {k: v[0] for k, v in parse_qs(raw.decode()).items()}
        if self.server.server_port == 443:
            return self.slack(body)
        if (
            self.path == "/delivery-fault"
            and self.headers.get("Authorization") == f"Bearer {MODEL_KEY}"
            and isinstance(body.get("channel"), str)
            and isinstance(body.get("reject"), bool)
        ):
            with lock:
                if body["reject"]:
                    rejected_channels.add(body["channel"])
                else:
                    rejected_channels.discard(body["channel"])
            return self.reply({"ok": True})
        if self.path == "/v1/chat/completions" and self.headers.get("Authorization") == f"Bearer {MODEL_KEY}":
            return self.model(body)
        self.reply({}, 404)

    def slack(self, body):
        authorized = self.headers.get("Authorization") == f"Bearer {TOKEN}"
        allowed = {k: body[k] for k in ("channel", "thread_ts", "ts", "text", "blocks", "user") if k in body}
        if isinstance(allowed.get("blocks"), str):
            allowed["blocks"] = json.loads(allowed["blocks"])
        with lock:
            result = {"ok": False, "error": "not_authed" if not authorized else "unsupported_fixture_route"}
            if authorized and self.path == "/api/chat.postMessage" and allowed.get("channel") in rejected_channels:
                result = {"ok": False, "error": "channel_not_found"}
            elif authorized and self.path == "/api/chat.postMessage":
                message = {**allowed, "ts": f"1890000000.{len(messages) + 1:06}"}
                messages.append(message)
                result = {"ok": True, "channel": message["channel"], "ts": message["ts"], "message": message}
            ledger.append({"path": self.path, "authorized": authorized, "request": allowed,
                           "response": json.loads(json.dumps(result))})
        self.reply(result)

    def model(self, body):
        history = body["messages"]
        users = [json.dumps(m.get("content")) for m in history if m["role"] == "user"]
        last = users[-1] if users else ""
        has_anchor = any(ANCHOR in item for item in users)
        after_tool = any(
            m["role"] == "tool" and CHECKPOINT in json.dumps(m)
            or m["role"] == "assistant" and CHECKPOINT in json.dumps(m.get("tool_calls"))
            for m in history
        )
        offered = any(t["function"]["name"] == "ask_user_confirm" for t in body.get("tools", []))
        call = None
        if "QA-CHECKPOINT" in last:
            if not after_tool and offered:
                call = {"id": "call_qa_checkpoint", "type": "function", "function": {
                    "name": "ask_user_confirm",
                    "arguments": json.dumps({"question": CHECKPOINT, "kind": "generic", "destructive": True}),
                }}
            answer = "Checkpoint confirmed." if after_tool else "Checkpoint confirmation tool unavailable."
        elif "QA-RECALL" in last:
            answer = f"Handoff reference: {ANCHOR}." if has_anchor else "No handoff reference in this thread."
        elif "QA-ROUTE" in last:
            answer = "Warehouse notice: loading dock opens at 09:15."
        else:
            answer = "Handoff reference recorded."
        with lock:
            ledger.append({"path": self.path, "kind": "deterministic_model", "anchor_in_user_history": has_anchor,
                           "user_turn_count": len(users), "checkpoint_tool_offered": offered,
                           "checkpoint_tool_requested": bool(call), "checkpoint_prior_tool": after_tool})
        meta = {"id": "chatcmpl-qa", "created": 1, "model": body["model"]}
        usage = {"prompt_tokens": 20, "completion_tokens": 10, "total_tokens": 30}
        finish = "tool_calls" if call else "stop"
        delta = {"role": "assistant", **({"tool_calls": [call]} if call else {"content": answer})}
        if not body.get("stream"):
            return self.reply({**meta, "object": "chat.completion", "usage": usage, "choices": [
                {"index": 0, "finish_reason": finish, "message": delta},
            ]})
        if call:
            call["index"] = 0
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        for choices, extra in [([{"index": 0, "delta": delta, "finish_reason": None}], {}),
                               ([{"index": 0, "delta": {}, "finish_reason": finish}], {}),
                               ([], {"usage": usage})]:
            chunk = {**meta, "object": "chat.completion.chunk", "choices": choices, **extra}
            self.wfile.write(("data: " + json.dumps(chunk) + "\n\n").encode())
        self.wfile.write(b"data: [DONE]\n\n")


async def relay(client_reader, client_writer):
    async def pipe(reader, writer):
        while data := await reader.read(65536):
            writer.write(data)
            await writer.drain()
        if writer.can_write_eof():
            writer.write_eof()

    try:
        reader, writer = await asyncio.open_connection("engine", 3000)
        try:
            await asyncio.gather(pipe(client_reader, writer), pipe(reader, client_writer))
        finally:
            writer.close()
    except OSError:
        pass
    finally:
        client_writer.close()


async def main():
    for port in (443, 8099):
        server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
        if port == 443:
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            context.load_cert_chain("/fixture/slack.crt", "/fixture/slack.key")
            server.socket = context.wrap_socket(server.socket, server_side=True)
        threading.Thread(target=server.serve_forever, daemon=True).start()
    async with await asyncio.start_server(relay, "0.0.0.0", 8098) as listener:
        await listener.serve_forever()


asyncio.run(main())
