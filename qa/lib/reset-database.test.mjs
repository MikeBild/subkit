import { SQL } from "bun";
import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("bug #1025: resetting a database preserves public schema access for restricted roles", async () => {
  const admin = new SQL({ url: process.env.DATABASE_URL, max: 1 });
  const name = `reset_test_${crypto.randomUUID().replaceAll("-", "")}`;
  const role = `${name}_reader`;
  const directory = await mkdtemp(join(tmpdir(), "reset-test-"));
  const evidence = join(directory, "evidence.json");
  let database;
  try {
    await admin.unsafe(`CREATE DATABASE "${name}"`);
    await admin.unsafe(`CREATE ROLE "${role}" NOLOGIN`);
    const url = new URL(process.env.DATABASE_URL);
    url.pathname = `/${name}`;
    database = new SQL({ url: url.href, max: 1 });
    await database.unsafe("CREATE TABLE public.old_data (id int)");
    const child = Bun.spawn(["bun", "qa/lib/reset-database.mjs", evidence], {
      env: { ...process.env, QA_EXTERNAL_DATABASE_URL: url.href },
      stdout: "pipe",
      stderr: "pipe",
    });
    const stderr = await new Response(child.stderr).text();
    expect(await child.exited, stderr).toBe(0);
    expect(JSON.parse(await readFile(evidence, "utf8")).remaining_relations).toBe(0);
    await database.unsafe("CREATE TABLE public.visible (value int)");
    await database.unsafe("INSERT INTO public.visible VALUES (42)");
    await database.unsafe(`GRANT SELECT ON public.visible TO "${role}"`);
    await database.unsafe(`SET ROLE "${role}"`);
    const rows = await database.unsafe("SELECT value FROM public.visible");
    expect(rows[0].value).toBe(42);
    const [privileges] = await database.unsafe(
      "SELECT has_schema_privilege(current_user, 'public', 'CREATE') AS can_create",
    );
    expect(privileges.can_create).toBe(false);
  } finally {
    await database?.close();
    await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.unsafe(`DROP ROLE IF EXISTS "${role}"`);
    await admin.close();
    await rm(directory, { recursive: true, force: true });
  }
}, 30000);
