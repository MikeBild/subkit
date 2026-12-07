import { describe, expect, test } from "bun:test";
import { cardToGoogleCard } from "@chat-adapter/gchat";
import { cardToBlockKit, type SlackCardElement } from "@chat-adapter/slack/blocks";
import { Card } from "chat";
import { en } from "../../../ui/src/i18n/en.ts";
import { VAULT_REVEALED, VAULT_SAMPLES } from "../cards/result-samples.ts";
import { VAULT_VIEW_KINDS, vaultFields } from "../catalog/vault.ts";
import { toChatSdkCard } from "./to-chat-sdk-card.ts";
import { vaultChildren } from "./vault-card.ts";

const labels = en.catalog;

describe("vaultChildren", () => {
  test("every kind renders masked fields and never a secret value", () => {
    for (const kind of VAULT_VIEW_KINDS) {
      const item = VAULT_SAMPLES[kind];
      const text = JSON.stringify(vaultChildren(item, labels));
      expect(text).toContain(item.name);
      expect(text).toContain(labels.vault.masked);
      for (const field of vaultFields(item).filter((entry) => entry.secret)) {
        const secret = VAULT_REVEALED[kind][field.key];
        if (secret) expect(text).not.toContain(secret);
      }
    }
  });

  test("identity and address show only their public hints", () => {
    const address = JSON.stringify(vaultChildren(VAULT_SAMPLES.address, labels));
    expect(address).toContain("Berlin, DE");
    expect(address).toContain(labels.vault.kind.address);
    expect(JSON.stringify(vaultChildren(VAULT_SAMPLES.identity, labels))).toContain("K. L.");
  });

  test("Slack and Google Chat accept the card", () => {
    const card = Card({ title: "Vault", children: vaultChildren(VAULT_SAMPLES.card, labels) });
    expect(cardToBlockKit(card as SlackCardElement).length).toBeGreaterThan(0);
    expect(JSON.stringify(cardToGoogleCard(card))).toContain("4242");
  });

  test("a result card carries the masked entry into every channel", () => {
    const card = {
      id: "c1",
      ref: "r1",
      kind: "result",
      title: "Address",
      state: "open",
      outcome: "success",
      summary: "Saved",
      vault: VAULT_SAMPLES.address,
    } as const;
    for (const channel of ["slack", "gchat", "telegram"] as const)
      expect(JSON.stringify(toChatSdkCard(card, channel, labels))).toContain("Berlin, DE");
  });
});
