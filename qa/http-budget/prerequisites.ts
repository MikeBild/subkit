import { S3Client, SQL } from "bun";

const env = process.env;
const docker = Bun.which("docker");
const composeAvailable = docker
  ? (await Bun.spawn([docker, "info"], { stdout: "ignore", stderr: "ignore" }).exited) === 0
  : false;
const database = env.QA_EXTERNAL_DATABASE_URL || env.DATABASE_URL;
const endpoint = env.QA_EXTERNAL_OBJECT_STORAGE_ENDPOINT;
let stage = "database";
try {
  if (!database && !composeAvailable) throw new Error("missing");
  stage = "object storage";
  if (!endpoint && !composeAvailable) throw new Error("missing");
  if (
    endpoint &&
    (!env.QA_EXTERNAL_OBJECT_STORAGE_BUCKET ||
      !env.QA_EXTERNAL_OBJECT_STORAGE_ACCESS_KEY_ID ||
      !env.QA_EXTERNAL_OBJECT_STORAGE_SECRET_ACCESS_KEY)
  )
    throw new Error("missing binding");
  if (database) {
    stage = "database";
    const sql = new SQL({ url: database, max: 1, connectionTimeout: 5 });
    try {
      await sql`SELECT 1`;
    } finally {
      await sql.close();
    }
  }
  if (endpoint) {
    stage = "object storage";
    const client = new S3Client({
      endpoint,
      virtualHostedStyle: false,
      bucket: env.QA_EXTERNAL_OBJECT_STORAGE_BUCKET,
      accessKeyId: env.QA_EXTERNAL_OBJECT_STORAGE_ACCESS_KEY_ID,
      secretAccessKey: env.QA_EXTERNAL_OBJECT_STORAGE_SECRET_ACCESS_KEY,
      region: env.QA_EXTERNAL_OBJECT_STORAGE_REGION || "us-east-1",
    });
    await client.list({ maxKeys: 1 });
  }
} catch {
  // Do not expose connection URLs or credentials from driver diagnostics.
  console.log(
    `Installation prerequisite unavailable: ${stage}; check its configured binding and connectivity.`,
  );
  process.exitCode = 77;
}
