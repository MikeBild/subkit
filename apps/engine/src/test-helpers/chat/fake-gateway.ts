import type { ChannelGateway, ChannelTarget, PostedMessage } from "../../chat/gateway.ts";
import type { ChatDelivery, InboundChatPlatform } from "../../chat/types.ts";
import type { CardView } from "../../conversations/public/elicitation.ts";

export interface PostedCard {
  readonly target: ChannelTarget;
  readonly card: CardView;
}

export class FakeGateway implements ChannelGateway {
  readonly sends: ChatDelivery[] = [];
  readonly updates: Array<{ delivery: ChatDelivery; platform_message_id: string }> = [];
  readonly approvals: PostedCard[] = [];

  constructor(readonly platform: InboundChatPlatform = "slack") {}

  async send(delivery: ChatDelivery): Promise<PostedMessage> {
    this.sends.push(delivery);
    return { platform_message_id: `msg-${this.sends.length}` };
  }

  async update(delivery: ChatDelivery, platform_message_id: string): Promise<void> {
    this.updates.push({ delivery, platform_message_id });
  }

  async postCard(target: ChannelTarget, card: CardView): Promise<PostedMessage> {
    this.approvals.push({ target, card });
    return { platform_message_id: `ap-${this.approvals.length}` };
  }
}
