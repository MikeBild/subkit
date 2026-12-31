import { describe, expect, test } from "bun:test";
import {
  isEmptySigningSecret,
  signingSecretMissing,
  signingSecretSetup,
  undecryptableSecretHint,
} from "./signing-secret.ts";

describe("the signing secret of an inbound hook", () => {
  test("is missing while the placeholder is stored and the signature is checked", () => {
    const signed = { source: "github", events: [] };
    expect(signingSecretMissing({ secret_placeholder: true, native_verifier_config: signed })).toBe(
      true,
    );
    expect(signingSecretMissing({ secret_placeholder: true, native_verifier_config: null })).toBe(
      true,
    );
    expect(
      signingSecretMissing({ secret_placeholder: false, native_verifier_config: signed }),
    ).toBe(false);
  });

  test("is never missing on a hook that skips the signature check", () => {
    expect(
      signingSecretMissing({ secret_placeholder: true, native_verifier_config: { skip: true } }),
    ).toBe(false);
  });

  test("counts blank text as empty and keeps everything else", () => {
    for (const blank of ["", " ", "\n\t"]) expect(isEmptySigningSecret(blank)).toBe(true);
    for (const value of ["s", " whsec_1 "]) expect(isEmptySigningSecret(value)).toBe(false);
  });

  test("AC-8: the guidance names all three ways and no internal function", () => {
    const text = signingSecretSetup("hook-1");
    expect(text).toContain("Set signing secret");
    expect(text).toContain("subkit hooks set-secret hook-1 --secret-file <path|->");
    expect(text).toContain("PUT /v1/webhooks/inbound/hook-1/secret");
    expect(text).toContain("inbound_hook:write");
    expect(text).not.toContain("rotateInboundSecret");
  });

  test('the hint for an undecryptable secret names all three ways and verify:"none"', () => {
    const hint = undecryptableSecretHint("hook-1");
    expect(hint).toContain("cannot be decrypted");
    expect(hint).toContain("Set signing secret");
    expect(hint).toContain("subkit hooks set-secret hook-1 --secret-file <path|->");
    expect(hint).toContain("PUT /v1/webhooks/inbound/hook-1/secret");
    expect(hint).toContain(
      'if the sender does not sign requests, set the trigger to verify:"none"',
    );
  });
});
