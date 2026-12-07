import type { VaultRevealError } from "@catalog/react/VaultItemView.tsx";
import { isFreshAuthRefusal } from "./entries";

export function revealError(error: unknown): VaultRevealError {
  if (isFreshAuthRefusal(error)) return "reauth";
  const status =
    typeof error === "object" && error !== null && "status" in error ? error.status : null;
  return status === 403 ? "forbidden" : "failed";
}
