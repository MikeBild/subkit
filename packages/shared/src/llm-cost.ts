export const COST_RATE_BASES = ["current", "recorded", "mixed"] as const;
export type CostRateBasis = (typeof COST_RATE_BASES)[number];

export const COST_PROJECTION_STATES = ["estimated", "no_history", "unknown_rhythm"] as const;
export const COST_PROJECTION_BASES = ["version", "workflow"] as const;
