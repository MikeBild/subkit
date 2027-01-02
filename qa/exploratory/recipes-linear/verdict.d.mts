export declare const goals: Record<string, string>;
export declare function stopped(error: Error): { status: string; actual_error: string };
export declare function missingGoals(
  rows: { id: string }[],
  error: Error,
): { id: string; status: string; actual_error: string }[];
export declare function mutations(journal: unknown[]): unknown[];
