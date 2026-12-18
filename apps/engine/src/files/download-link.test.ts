import { describe, expect, test } from "bun:test";
import {
  FILE_DOWNLOAD_LINK_TTL_SECONDS,
  mintFileDownloadToken,
  verifyFileDownloadToken,
} from "./download-link.ts";

const NOW = new Date("2026-12-17T10:00:00.000Z");
const CLAIMS = {
  tenant_id: "11111111-1111-4111-8111-111111111111",
  file_id: "22222222-2222-4222-8222-222222222222",
  version: 3,
  sha256: "a".repeat(64),
  principal_kind: "user" as const,
  principal_id: "33333333-3333-4333-8333-333333333333",
};

function at(seconds: number): Date {
  return new Date(NOW.getTime() + seconds * 1000);
}

describe("file download link token", () => {
  test("a minted token verifies and carries the file, version and actor", () => {
    const minted = mintFileDownloadToken(CLAIMS, NOW);
    const check = verifyFileDownloadToken(minted.token, at(1));
    expect(check.ok).toBe(true);
    if (!check.ok) return;
    expect(check.claims).toMatchObject(CLAIMS);
    expect(check.claims.link_id).toBe(minted.link_id);
    expect(check.claims.expires_at.getTime()).toBe(at(FILE_DOWNLOAD_LINK_TTL_SECONDS).getTime());
  });

  test("the token expires after the link lifetime", () => {
    const { token } = mintFileDownloadToken(CLAIMS, NOW);
    expect(verifyFileDownloadToken(token, at(FILE_DOWNLOAD_LINK_TTL_SECONDS - 1)).ok).toBe(true);
    expect(verifyFileDownloadToken(token, at(FILE_DOWNLOAD_LINK_TTL_SECONDS))).toEqual({
      ok: false,
      code: "link_expired",
    });
  });

  test("a changed claim or signature is refused", () => {
    const { token } = mintFileDownloadToken(CLAIMS, NOW);
    const [prefix, body, signature] = token.split(".") as [string, string, string];
    const claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    const forged = Buffer.from(
      JSON.stringify({ ...claims, f: "44444444-4444-4444-8444-444444444444" }),
    ).toString("base64url");
    const longer = Buffer.from(JSON.stringify({ ...claims, e: claims.e + 86_400 })).toString(
      "base64url",
    );
    const flipped = `${signature.slice(0, -1)}${signature.endsWith("0") ? "1" : "0"}`;
    for (const candidate of [
      `${prefix}.${forged}.${signature}`,
      `${prefix}.${longer}.${signature}`,
      `${prefix}.${body}.${flipped}`,
      `${prefix}.${body}.`,
      `v2.${body}.${signature}`,
      `${prefix}.${body}`,
      "",
      "not-a-token",
      "x".repeat(4096),
    ])
      expect(verifyFileDownloadToken(candidate, at(1))).toEqual({
        ok: false,
        code: "link_invalid",
      });
    expect(verifyFileDownloadToken(undefined, at(1)).ok).toBe(false);
  });

  test("two links for the same file are distinct", () => {
    const first = mintFileDownloadToken(CLAIMS, NOW);
    const second = mintFileDownloadToken(CLAIMS, NOW);
    expect(first.token).not.toBe(second.token);
    expect(first.link_id).not.toBe(second.link_id);
  });

  test("a file without a recorded hash still gets a verifiable link", () => {
    const { token } = mintFileDownloadToken({ ...CLAIMS, sha256: null }, NOW);
    const check = verifyFileDownloadToken(token, at(1));
    expect(check.ok && check.claims.sha256).toBeNull();
  });
});
