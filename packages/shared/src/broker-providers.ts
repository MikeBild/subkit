export const brokerProviderSlugs = ["github", "slack", "notion", "linear", "hubspot"] as const;
export type BrokerProviderSlug = (typeof brokerProviderSlugs)[number];
export const brokerProviderNames: Record<(typeof brokerProviderSlugs)[number], string> = {
  github: "GitHub",
  slack: "Slack",
  notion: "Notion",
  linear: "Linear",
  hubspot: "HubSpot",
};
