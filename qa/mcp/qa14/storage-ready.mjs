// Read-only readiness check before the launcher can reset external resources.
import { S3Client } from "bun";

const env = name => process.env[`QA_EXTERNAL_OBJECT_STORAGE_${name}`];
const client = new S3Client({
  endpoint: env("ENDPOINT"), bucket: env("BUCKET"),
  region: env("REGION") ?? "us-east-1",
  accessKeyId: env("ACCESS_KEY_ID"), secretAccessKey: env("SECRET_ACCESS_KEY"),
  virtualHostedStyle: false,
});
// Bound even an endpoint that accepts a connection but never answers.
const timer = setTimeout(() => process.exit(1), 10000);
try {
  await client.list({ maxKeys: 1 });
} catch {
  // Do not expose endpoints, credentials or provider error messages in receipts.
  process.exitCode = 1;
} finally {
  clearTimeout(timer);
}
