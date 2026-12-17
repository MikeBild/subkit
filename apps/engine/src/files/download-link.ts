import { z } from "zod";
import { getConfig } from "../config/index.ts";
import { secretComparisonProof, secureEqual } from "../crypto/index.ts";

export const FILE_DOWNLOAD_PATH = "/v1/file-download";
export const FILE_DOWNLOAD_LINK_TTL_SECONDS = 10 * 60;
const SIGNING_DOMAIN = "file-download-link/v1";
const TOKEN_PREFIX = "v1";

const LinkClaimsSchema = z
  .object({
    t: z.uuid(),
    f: z.uuid(),
    v: z.number().int().positive(),
    h: z.string().min(1).max(128).nullable(),
    k: z.enum(["user", "system_account"]),
    p: z.string().min(1).max(200),
    a: z.string().min(1).max(200).optional(),
    e: z.number().int().positive(),
    j: z.uuid(),
  })
  .strict();

export interface FileDownloadLinkClaims {
  tenant_id: string;
  file_id: string;
  version: number;
  sha256: string | null;
  principal_kind: "user" | "system_account";
  principal_id: string;
  api_key_id?: string;
  expires_at: Date;
  link_id: string;
}

export type FileDownloadLinkCheck =
  | { ok: true; claims: FileDownloadLinkClaims }
  | { ok: false; code: "link_invalid" | "link_expired" };

function sign(body: string): string {
  return secretComparisonProof(SIGNING_DOMAIN, body);
}

export function mintFileDownloadToken(
  input: Omit<FileDownloadLinkClaims, "expires_at" | "link_id">,
  now: Date = new Date(),
): { token: string; expires_at: Date; link_id: string } {
  const expires_at = new Date(now.getTime() + FILE_DOWNLOAD_LINK_TTL_SECONDS * 1000);
  const link_id = crypto.randomUUID();
  const claims = LinkClaimsSchema.parse({
    t: input.tenant_id,
    f: input.file_id,
    v: input.version,
    h: input.sha256,
    k: input.principal_kind,
    p: input.principal_id,
    ...(input.api_key_id ? { a: input.api_key_id } : {}),
    e: Math.floor(expires_at.getTime() / 1000),
    j: link_id,
  });
  const body = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  return { token: `${TOKEN_PREFIX}.${body}.${sign(body)}`, expires_at, link_id };
}

export function verifyFileDownloadToken(
  token: string | undefined,
  now: Date = new Date(),
): FileDownloadLinkCheck {
  if (!token || token.length > 2048) return { ok: false, code: "link_invalid" };
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX) return { ok: false, code: "link_invalid" };
  const body = parts[1] ?? "";
  const signature = parts[2] ?? "";
  if (!body || !secureEqual(signature, sign(body))) return { ok: false, code: "link_invalid" };
  let parsed: z.infer<typeof LinkClaimsSchema>;
  try {
    parsed = LinkClaimsSchema.parse(JSON.parse(Buffer.from(body, "base64url").toString("utf8")));
  } catch {
    return { ok: false, code: "link_invalid" };
  }
  if (parsed.e * 1000 <= now.getTime()) return { ok: false, code: "link_expired" };
  return {
    ok: true,
    claims: {
      tenant_id: parsed.t,
      file_id: parsed.f,
      version: parsed.v,
      sha256: parsed.h,
      principal_kind: parsed.k,
      principal_id: parsed.p,
      ...(parsed.a ? { api_key_id: parsed.a } : {}),
      expires_at: new Date(parsed.e * 1000),
      link_id: parsed.j,
    },
  };
}

export function fileDownloadUrl(token: string): string | null {
  let base: string | undefined;
  try {
    base = getConfig().server.public_base_url ?? undefined;
  } catch {
    base = undefined;
  }
  if (!base) return null;
  return `${base.replace(/\/+$/, "")}${FILE_DOWNLOAD_PATH}?token=${encodeURIComponent(token)}`;
}
