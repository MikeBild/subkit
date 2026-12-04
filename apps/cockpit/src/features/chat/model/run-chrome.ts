/**
 * What a conversation shows around the transcript. In a task-run conversation the run strip
 * under the header already carries the title, the state and the current step, so the state is
 * shown once there (R4): no header badge, no setup line, no playbook line in the transcript.
 * The playbook stays reachable through the header's playbook button.
 */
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
