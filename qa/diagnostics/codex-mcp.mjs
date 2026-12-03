import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
export async function connectedUpraft(server) {
  if (!server) throw Error("Set QA_UPRAFT_MCP_SERVER to the connected Upraft server name");
  const proc = spawn("codex", ["app-server"], {
    stdio: ["pipe", "pipe", "ignore"],
  });
  const pending = new Map();
  let seq = 0;
  let transportError;
  const lines = createInterface({ input: proc.stdout });
  lines.on("line", (line) => {
    let m;
    try {
      m = JSON.parse(line);
    } catch {
      return;
    }
    const waiter = pending.get(m.id);
    if (!waiter) return;
    pending.delete(m.id);
    if (m.error)
      waiter.reject(Error("Codex MCP request failed " + m.error.code));
    else waiter.resolve(m.result);
  });
  function close() {
    lines.close();
    proc.stdin.end();
    proc.kill();
  }
  proc.stdin.on("error", fail);
  proc.on("error", fail);
  proc.on("exit", () => fail(Error("Codex MCP connection closed")));
  function fail(e) {
    transportError = e;
    for (const p of pending.values()) p.reject(e);
    pending.clear();
  }
  async function rpc(method, params) {
    if (transportError) throw transportError;
    const id = ++seq;
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        timer = setTimeout(() => {
          pending.delete(id);
          reject(Error("Codex MCP timed out at " + method));
        }, 60000);
        proc.stdin.write(JSON.stringify({ id, method, params }) + "\n");
      });
    } finally {
      clearTimeout(timer);
    }
  }
  try {
    await rpc("initialize", {
      clientInfo: { name: "subkit_qa", version: "1.0" },
      capabilities: { experimentalApi: true },
    });
    proc.stdin.write('{"method":"initialized"}\n');
    const t = await rpc("thread/start", {
      ephemeral: true,
      sandbox: "read-only",
    });
    return {
      close,
      call: async (tool, args) => {
        const r = await rpc("mcpServer/tool/call", {
          threadId: t.thread.id,
          server,
          tool,
          arguments: args,
        });
        if (r.isError) throw Error("Upraft MCP " + tool + " failed");
        const payload = r.structuredContent ?? JSON.parse(r.content.find(item => item.type === "text")?.text);
        if (!payload || typeof payload !== "object") throw Error("Upraft MCP returned an invalid payload");
        return payload;
      },
    };
  } catch (e) {
    close();
    throw e;
  }
}
