export type PaletteGroupId =
  | "recent"
  | "pages"
  | "workflows"
  | "agents"
  | "conversations"
  | "settings";

export interface PaletteLink {
  id: string;
  label: string;
  sub?: string | undefined;
  href: string;
}

export interface PaletteLinkGroup {
  id: PaletteGroupId;
  items: readonly PaletteLink[];
}

export interface PaletteSource {
  pages: readonly PaletteLink[];
  workflows: readonly { id: string; name: string; category?: string | null }[];
  agents: readonly { id: string; name: string; category?: string | null }[];
  conversations: readonly { id: string; title: string | null }[];
  settings: readonly PaletteLink[];
}

export interface PaletteWords {
  workflow: string;
  agent: string;
  conversation: string;
  untitled: string;
}

export function paletteLinkGroups(
  source: PaletteSource,
  words: PaletteWords,
  hrefs: {
    workflow(id: string): string;
    agent(id: string): string;
    conversation(id: string): string;
  },
): { groups: PaletteLinkGroup[]; recent: PaletteLinkGroup[] } {
  const workflows = source.workflows.map((workflow) => ({
    id: `workflow:${workflow.id}`,
    label: workflow.name,
    sub: workflow.category || words.workflow,
    href: hrefs.workflow(workflow.id),
  }));
  const agents = source.agents.map((agent) => ({
    id: `agent:${agent.id}`,
    label: agent.name,
    sub: agent.category || words.agent,
    href: hrefs.agent(agent.id),
  }));
  const conversations = source.conversations.map((conversation) => ({
    id: `conversation:${conversation.id}`,
    label: conversation.title?.trim() || words.untitled,
    sub: words.conversation,
    href: hrefs.conversation(conversation.id),
  }));
  const groups: PaletteLinkGroup[] = [
    { id: "pages", items: source.pages },
    { id: "workflows", items: workflows },
    { id: "agents", items: agents },
    { id: "conversations", items: conversations },
    { id: "settings", items: source.settings },
  ];
  const recent: PaletteLinkGroup[] = [
    {
      id: "recent",
      items: [...workflows.slice(0, 2), ...agents.slice(0, 1), ...conversations.slice(0, 1)],
    },
    { id: "pages", items: source.pages },
  ];
  return { groups, recent };
}
