import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_READY_EVENT } from "@shared/device/local-launch.ts";

const recorder = (root: string) => `const fs = require("node:fs");
const root = ${JSON.stringify(root)};
const record = (name) => {
  fs.appendFileSync(root + "/calls.log", name + "\\n");
  fs.writeFileSync(root + "/" + name + ".pid", String(process.pid));
  if (fs.existsSync(root + "/fail-" + name)) { console.error(name + " refused"); process.exit(1); }
};`;

const PROGRAMS: Record<string, string> = {
  initdb: `record("initdb"); const data = process.argv[process.argv.indexOf("-D") + 1];
    fs.mkdirSync(data, { recursive: true }); fs.writeFileSync(data + "/PG_VERSION", "18");`,
  postgres: `record("postgres"); setInterval(() => {}, 1000);`,
  pg_isready: "",
  pg_ctl: "process.exit(1);",
  pg_dump: `record("pg_dump"); fs.writeFileSync(process.argv[process.argv.indexOf("-f") + 1], "dump");`,
};

const ENGINE = `record("engine");
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("ok") });
console.log(JSON.stringify({ event: ${JSON.stringify(LOCAL_READY_EVENT)}, port: server.port, reassigned: false }));
process.on("SIGTERM", () => process.exit(0));`;

export function fakeLocalRuntime(resources: string) {
  const local = join(resources, "local");
  const programs = join(local, "postgres", "bin");
  mkdirSync(programs, { recursive: true });
  const script = (path: string, body: string) =>
    writeFileSync(path, `#!${process.execPath}\n${recorder(resources)}\n${body}\n`, {
      mode: 0o755,
    });
  for (const [name, body] of Object.entries(PROGRAMS)) script(join(programs, name), body);
  script(join(local, "engine"), ENGINE);
  const flag = (name: string) => join(resources, `fail-${name}`);
  return {
    postgresDir: join(local, "postgres"),
    engine: join(local, "engine"),
    calls: () =>
      existsSync(join(resources, "calls.log"))
        ? readFileSync(join(resources, "calls.log"), "utf8").trim().split("\n")
        : [],
    fail: (name: string) => writeFileSync(flag(name), ""),
    repair: (name: string) => rmSync(flag(name), { force: true }),
    pid: (name: string) => Number(readFileSync(join(resources, `${name}.pid`), "utf8")),
  };
}

export async function until(condition: () => boolean, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("the condition was not met in time");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
