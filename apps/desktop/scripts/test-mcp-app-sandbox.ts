import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const dir = await mkdtemp(join(tmpdir(), "subkit-electron-mcp-app-"));
const entry = join(dir, "main.ts");
const receipt = join(dir, "verified");
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/child") childRequests++;
    if (path === "/") {
      return new Response("<!doctype html><title>Cockpit fixture</title>", {
        headers: { "content-type": "text/html" },
      });
    }
    return new Response("online");
  },
});
let childRequests = 0;
const source = `
import { app, BrowserWindow } from "electron";
import { writeFileSync } from "node:fs";
import { confineMcpAppSubframes } from ${JSON.stringify(join(root, "apps/desktop/src/main/hardening.ts"))};
app.whenReady().then(async () => {
  const options = { show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } };
  const windows = [new BrowserWindow(options), new BrowserWindow(options)];
  for (const window of windows) confineMcpAppSubframes(window.webContents);
  for (const window of windows) {
    await window.loadURL(${JSON.stringify(server.url.href)});
    const result = await window.webContents.executeJavaScript(${JSON.stringify(`
      (async () => {
        if (document.title !== "Cockpit fixture" || await (await fetch("/health")).text() !== "online") return false;
        const frame = document.createElement("iframe");
        frame.sandbox = "allow-scripts";
        const reply = new Promise(resolve => addEventListener("message", e => {
          if (e.source === frame.contentWindow) resolve(e.data);
        }));
        frame.srcdoc = '<script>fetch(' + JSON.stringify(location.origin + "/child") + ', { mode: "no-cors" }).then(() => parent.postMessage("allowed", "*"), () => parent.postMessage("blocked", "*"))<\\/script>';
        document.body.append(frame);
        return (await reply) === "blocked";
      })()
    `)});
    if (!result) throw new Error("Cockpit or subframe regression");
    window.destroy();
  }
  writeFileSync(${JSON.stringify(receipt)}, "ok");
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
`;
try {
  await Bun.write(entry, source);
  const build = await Bun.build({
    entrypoints: [entry],
    outdir: dir,
    naming: "main.cjs",
    target: "node",
    format: "cjs",
    external: ["electron"],
  });
  if (!build.success) throw new Error(build.logs.map((log) => log.message).join("\n"));
  const electron = join(root, "apps/desktop/node_modules/.bin/electron");
  const proc = Bun.spawn([electron, build.outputs[0]!.path], {
    stdout: "inherit",
    stderr: "inherit",
    timeout: 30_000,
  });
  if ((await proc.exited) !== 0 || (await readFile(receipt, "utf8")) !== "ok" || childRequests)
    throw new Error("Electron MCP App sandbox check failed");
} finally {
  server.stop(true);
  await rm(dir, { recursive: true, force: true });
}
