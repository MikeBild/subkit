export interface TeardownReceipt {
  readonly compose_down_exit?: number;
  readonly remaining_project_resources?: number;
  readonly database?: string;
  readonly remaining_relations?: number;
  readonly database_started?: boolean;
}

export function teardownClean(receipt: TeardownReceipt): boolean {
  if (receipt.database === "external") return receipt.remaining_relations === 0;
  if (receipt.database_started === false) return true;
  return receipt.compose_down_exit === 0 && receipt.remaining_project_resources === 0;
}
