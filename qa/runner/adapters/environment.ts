import { join } from "node:path";
import { SQL } from "bun";
import { jobDatabaseUrl, prependPath } from "../core/environment.ts";
import { dockerAvailable } from "./subject.ts";

const JOURNEY_DATABASE = "journeys";

async function ensureDatabase(adminUrl: string, name: string): Promise<void> {
  const sql = new SQL({ url: adminUrl, max: 1, prepare: false });
  try {
    const rows = await sql`SELECT 1 FROM pg_database WHERE datname = ${name}`;
    if (!rows.length) await sql.unsafe(`CREATE DATABASE "${name}"`);
  } finally {
    await sql.close();
  }
}

export async function withoutDockerEnv(
  root: string,
  subjectEnv: Readonly<Record<string, string>>,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<Record<string, string>> {
  if (await dockerAvailable(root)) return { ...subjectEnv };
  const next: Record<string, string> = {
    ...subjectEnv,
    PATH: prependPath(join(root, "qa/runner/shims/no-docker"), subjectEnv.PATH ?? env.PATH),
  };
  const url = env.QA_EXTERNAL_DATABASE_URL
    ? null
    : jobDatabaseUrl(env.DATABASE_URL, JOURNEY_DATABASE);
  if (url && env.DATABASE_URL) {
    await ensureDatabase(env.DATABASE_URL, JOURNEY_DATABASE);
    next.QA_EXTERNAL_DATABASE_URL = url;
  }
  return next;
}
