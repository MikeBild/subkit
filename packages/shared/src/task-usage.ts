export const TASK_USAGE_PERIODS = ["last_run", "current_month"] as const;
export type TaskUsagePeriod = (typeof TASK_USAGE_PERIODS)[number];

export const TASK_USAGE_NOT_INCLUDED = ["workflow_run_model_calls"] as const;
export const TASK_USAGE_ATTRIBUTIONS = ["conversation_turns", "conversation_removed"] as const;
export type TaskUsageAttribution = (typeof TASK_USAGE_ATTRIBUTIONS)[number];
