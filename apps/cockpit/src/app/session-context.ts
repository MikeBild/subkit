import { createContext, useContext } from "react";
import type { Bootstrap } from "@/api/client";

export const SessionContext = createContext<Bootstrap | null>(null);

export function useOptionalSession(): Bootstrap | null {
  return useContext(SessionContext);
}

export function principalName(principal: Bootstrap["principal"], fallback: string): string {
  return principal.display_name?.trim() || principal.email || principal.role_name || fallback;
}
