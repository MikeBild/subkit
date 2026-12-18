import { createHash } from 'node:crypto';

export function fingerprint(bytes) {
  return { size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}

export async function readContent(response) {
  const bytes = Buffer.from(await response.arrayBuffer());
  return { status: response.status, ...fingerprint(bytes) };
}
