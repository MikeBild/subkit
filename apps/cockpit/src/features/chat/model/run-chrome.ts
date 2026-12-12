export interface ConversationChrome {
  headerBadge: boolean;
  headerSummary: boolean;
  playbookLine: boolean;
}

export function conversationChrome(input: {
  runStrip: boolean;
  contextOpen: boolean;
}): ConversationChrome {
  return {
    headerBadge: !input.runStrip,
    headerSummary: !input.runStrip,
    playbookLine: !input.runStrip && !input.contextOpen,
  };
}
