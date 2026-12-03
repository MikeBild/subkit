// Empties an external S3-compatible bucket for one journey run (Bun only: uses the built-in Bun.S3Client).
//   bun qa/lib/reset-bucket.mjs <evidence.json>     reads QA_EXTERNAL_OBJECT_STORAGE_{ENDPOINT,BUCKET,REGION,ACCESS_KEY_ID,SECRET_ACCESS_KEY}
// Deletes every object in the bucket, then lists it again. The bucket itself belongs to the caller; it is never deleted.
import { S3Client } from "bun";
import { writeFileSync } from "node:fs";

const evidence = process.argv[2];
const env = name => process.env["QA_EXTERNAL_OBJECT_STORAGE_" + name];
if (!evidence || !env("ENDPOINT") || !env("BUCKET")) {
  console.error("usage: QA_EXTERNAL_OBJECT_STORAGE_ENDPOINT=… QA_EXTERNAL_OBJECT_STORAGE_BUCKET=… bun qa/lib/reset-bucket.mjs <evidence.json>");
  process.exit(2);
}
const client = new S3Client({ endpoint: env("ENDPOINT"), bucket: env("BUCKET"), region: env("REGION") ?? "us-east-1",
  accessKeyId: env("ACCESS_KEY_ID"), secretAccessKey: env("SECRET_ACCESS_KEY"), virtualHostedStyle: false });

async function keys() {
  const found = [];
  let token;
  do {
    const page = await client.list({ maxKeys: 1000, ...(token ? { continuationToken: token } : {}) });
    found.push(...(page.contents ?? []).map(o => o.key));
    token = page.isTruncated ? page.nextContinuationToken : undefined;
  } while (token);
  return found;
}

const before = await keys();
for (const key of before) await client.delete(key);
const remaining = (await keys()).length;
writeFileSync(evidence, JSON.stringify({ object_storage: "external", deleted_objects: before.length, remaining_objects: remaining }) + "\n");
if (remaining !== 0) process.exit(1);
