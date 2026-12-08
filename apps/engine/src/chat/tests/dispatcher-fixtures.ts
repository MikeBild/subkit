import { afterAll, beforeAll } from "bun:test";
import {
  type ConversationTestCtx,
  createConversationTestCtx,
} from "../../conversations/tests/setup.ts";
import { FakeGateway } from "../../test-helpers/chat/fake-gateway.ts";
import { createDeterministicHexFactory } from "../../test-helpers/determinism/ids.ts";

let nextHex = createDeterministicHexFactory(0xc4a7d15);

export const detBytes = (n: number): Buffer => Buffer.from(nextHex(n), "hex");

export class FakeSlackAdapter extends FakeGateway {}

export let ctx: ConversationTestCtx;

export function setupChatDispatcher(): void {
  nextHex = createDeterministicHexFactory(0xc4a7d15);
  beforeAll(async () => {
    ctx = await createConversationTestCtx("dispatcher");
  });
  afterAll(async () => {
    await ctx.cleanup();
  });
}
